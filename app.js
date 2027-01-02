(function () {
  "use strict";

  // =========================================================================
  // 1. CONSTANTS, DEFAULT STATE & SAFE STORAGE
  // =========================================================================
  const LS_STATE_KEY = "horizon_v2_state";
  const LS_DOCS_KEY = "horizon_v2_docs";
  const LS_CKPT_KEY = "horizon_v2_checkpoints";
  const LS_CLOUD_KEY = "horizon_v2_cloud_cfg";
  const CLOUD_MAX_PDF_BYTES = 45 * 1024 * 1024; // 45MB safe margin for Supabase free 50MB limit
  const IDB_NAME = "horizon_pdf_db_v2";
  const IDB_STORE = "pdfs";
  const SCRATCH_PDF_KEY = "__scratch__";
  const MAX_UNDO = 50;
  const MAX_BASE_CANVAS_DIM = 4096; // Safe for iOS Safari GPU limit
  const DEFAULT_WORLD_W = 3370;
  const DEFAULT_WORLD_H = 2384;
  const DEFAULT_MM_PER_PT = 94.6334; // Verified from X1-1..22, Y1-17..1, Y14..Y1
  const DEFAULT_H2_BBOX = { x: 400, y: 1210, w: 1280, h: 990 };

  const PDFJS_CDNS = [
    {
      lib: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
      worker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"
    },
    {
      lib: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
      worker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js"
    }
  ];

  const PDFLIB_CDNS = [
    "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
    "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js"
  ];

  const EXTRA_COLORS = ["#06b6d4", "#ec4899", "#84cc16", "#f43f5e", "#a78bfa", "#14b8a6", "#eab308", "#fb7185"];

  function createDefaultLayers() {
    return [
      {
        id: "purple", name: "Tím", color: "#9333ea", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      },
      {
        id: "yellow", name: "Vàng", color: "#eab308", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      },
      {
        id: "green", name: "Xanh lá", color: "#16a34a", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      },
      {
        id: "orange", name: "Cam", color: "#ea580c", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      },
      {
        id: "blue", name: "Xanh dương", color: "#2563eb", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      },
      {
        id: "red", name: "Đỏ", color: "#dc2626", visible: true, opacity: 0.42,
        pattern: "solid",
        note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      }
    ];
  }

  function createInitialState() {
    return {
      schemaVersion: 2,
      pdfKey: SCRATCH_PDF_KEY,
      pdfName: "",
      worldW: DEFAULT_WORLD_W,
      worldH: DEFAULT_WORLD_H,
      h2Bbox: { ...DEFAULT_H2_BBOX },
      mmPerWorldPx: DEFAULT_MM_PER_PT,
      scaleSource: "Mặc định Horizon (1pt = 94.63 mm)",
      autoCalPairs: [],
      blendMode: "multiply",
      darkCad: false,
      labelMode: "off", // 'off' | 'compact' | 'full' — fixes IMG_0392
      showLegend: false,
      autoFill: true,
      activeLayerId: "purple",
      activePattern: "solid",
      lassoMode: "freehand", // 'freehand' | 'straight' (supports hybrid mixing in same region)
      inkMode: "pen",        // 'pen' | 'keyboard' (v2.0.14: viết tay hoặc gõ bàn phím trực tiếp)
      inkTextSize: "md",     // 'sm' | 'md' | 'lg'
      nextRegionSeq: 1,
      layers: createDefaultLayers(),
      regions: [], // { id, name, layerId, pattern, points:[{x,y}] }
      inks: [],    // { id, layerId, color, width, points:[{x,y,p}] }
      pins: [],    // { id, layerId, x, y, text, fontSize }
      progressTasks: [], // { id, name, zone, layerId, team, status, progress, planQty, doneQty, unit, startDate, dueDate, note, updatedAt }
      laborLogs: [],     // { id, date, team, taskId, workName, workers, hoursPerWorker, wagePerDay, qtyDone, unit, normPerManDay, note, updatedAt }
      workerDirectory: [], // { id, name, code, team, trade, wagePerDay, avatar, note, updatedAt }
      attendanceDays: {},  // { "YYYY-MM-DD": { inPhoto, inTime, inTeam, inCrops:[], outPhoto, outTime, outTeam, outCrops:[], records:{} } }
      monthlyPayrollAdj: {}, // { "YYYY-MM": { workerId: { advance: 0, bonusPenalty: 0, note: "" } } }
      externalCrewLogs: [],  // { id, date, teamName, workDesc, skilledCount, helperCount, outCount, inTime, outTime, breakHours, regHours, otHours, otMult, otSkilled, otHelper, skilledWage, helperWage, inPhoto, outPhoto, inDots:[], outDots:[], note, updatedAt }
      view: { zoom: 0.25, panX: 0, panY: 0 },
      spen: {
        preset: "auto",       // 'auto' | 'spen' | 'touch_pc'
        onlyPenDraw: false,
        airView: true,
        pressureSmooth: true,
        barrelAction: "ortho90",
        aimMode: "auto"       // 'auto' | 'on' | 'off'
      }
    };
  }

  let state = createInitialState();
  let historyStack = [];
  let redoStack = [];
  let isDirty = false;
  let saveTimer = null;
  let lastSavedAt = null;

  // Runtime transient state
  let pdfDoc = null;
  let pdfPage = null;
  let pdfArrayBuffer = null;
  let pdfjsReady = false;
  let pdflibReady = false;
  let baseCanvasScale = 1;
  let hiResTimer = null;
  let pdfTextCache = [];
  let searchHits = [];
  let searchIndex = -1;

  let currentTool = "pan"; // default safe pan tool — fixes IMG_0389
  let detectedPen = false;
  let orthoLock = false;
  let snapEnabled = true;
  let selectedId = null; // region id or pin id
  let selectedType = null; // 'region' | 'pin'
  let draftPoints = [];
  let draftStrokeMarks = []; // start indices in draftPoints for per-point / per-freehand-stroke undo
  let hoverWorld = null;
  let rectStartWorld = null;
  let activePointers = new Map();
  let gestureState = null;
  let cal2PtMode = false;
  let calTargetMm = 98105;
  let toastTimer = null;
  let splitRenderNonce = 0;
  let currentTab = "draw";
  let laborSelectedDate = "";
  let pendingInlineNote = null;
  let pendingInlinePhotos = [];
  let cloudCfg = null;
  let cloudPushTimer = null;
  let cloudPollTimer = null;
  let cloudBusy = false;
  let pendingExport = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(msg, ms = 2200) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("is-open");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-open"), ms);
  }

  function safeLsGet(key) {
    try { return window.localStorage ? window.localStorage.getItem(key) : null; }
    catch (_) { return null; }
  }
  function safeLsSet(key, val) {
    try { if (window.localStorage) window.localStorage.setItem(key, val); return true; }
    catch (_) { return false; }
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      try {
        if (!window.indexedDB) { reject(new Error("No IndexedDB")); return; }
        const req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IDB error"));
      } catch (err) { reject(err); }
    });
  }

  function computePdfKey(arrayBuf, name) {
    try {
      const bytes = new Uint8Array(arrayBuf);
      let h1 = 0x811c9dc5;
      let h2 = 0x01000193;
      const len = bytes.length;
      for (let i = 0; i < len; i++) {
        const b = bytes[i];
        h1 ^= b;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= (b ^ (i & 0xff));
        h2 = Math.imul(h2, 0x85ebca6b);
      }
      const lenHex = (len >>> 0).toString(16);
      const h1Hex = (h1 >>> 0).toString(16).padStart(8, "0");
      const h2Hex = (h2 >>> 0).toString(16).padStart(8, "0");
      return "pdf_" + lenHex + "_" + h1Hex + h2Hex;
    } catch (_) {
      return "pdf_name_" + sanitizeFilename(name || "unknown");
    }
  }

  function createFreshPdfState(pdfKey, pdfName) {
    const fresh = createInitialState();
    fresh.pdfKey = pdfKey || SCRATCH_PDF_KEY;
    fresh.pdfName = pdfName || "";
    fresh.scaleSource = "Mặc định (bấm vào đây để hiệu chuẩn mm)";
    // Carry over global UI & S Pen preferences without copying old color layers/regions
    fresh.darkCad = !!state.darkCad;
    fresh.blendMode = state.darkCad ? "screen" : (state.blendMode || "multiply");
    fresh.labelMode = state.labelMode || "off";
    fresh.showLegend = !!state.showLegend;
    fresh.autoFill = state.autoFill !== undefined ? !!state.autoFill : true;
    fresh.activePattern = state.activePattern || "solid";
    fresh.lassoMode = (state.lassoMode === "straight") ? "straight" : "freehand";
    fresh.spen = Object.assign(createInitialState().spen, state.spen || {});
    return fresh;
  }

  function getSavedDocsMap() {
    try {
      const raw = safeLsGet(LS_DOCS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : {};
    } catch (_) { return {}; }
  }

  function hasProjectContent(docState) {
    if (!docState || typeof docState !== "object") return false;
    const hasAtt = docState.attendanceDays && typeof docState.attendanceDays === "object" &&
      Object.keys(docState.attendanceDays).length > 0;
    return (Array.isArray(docState.regions) && docState.regions.length > 0) ||
      (Array.isArray(docState.inks) && docState.inks.length > 0) ||
      (Array.isArray(docState.pins) && docState.pins.length > 0) ||
      (Array.isArray(docState.progressTasks) && docState.progressTasks.length > 0) ||
      (Array.isArray(docState.laborLogs) && docState.laborLogs.length > 0) ||
      (Array.isArray(docState.externalCrewLogs) && docState.externalCrewLogs.length > 0) ||
      (Array.isArray(docState.workerDirectory) && docState.workerDirectory.length > 0) ||
      !!hasAtt;
  }

  function stripHeavyPhotosForLsCache(docState) {
    try {
      const clone = JSON.parse(JSON.stringify(docState));
      if (Array.isArray(clone.externalCrewLogs)) {
        clone.externalCrewLogs.forEach((e) => {
          if (e && e.inPhoto && e.inPhoto.length > 40000) e.inPhoto = "";
          if (e && e.outPhoto && e.outPhoto.length > 40000) e.outPhoto = "";
          if (e && Array.isArray(e.outBatches)) {
            e.outBatches.forEach((b) => { if (b && b.photo && b.photo.length > 40000) b.photo = ""; });
          }
        });
      }
      if (clone.attendanceDays && typeof clone.attendanceDays === "object") {
        Object.keys(clone.attendanceDays).forEach((dk) => {
          const d = clone.attendanceDays[dk];
          if (!d) return;
          if (d.inPhoto && d.inPhoto.length > 40000) d.inPhoto = "";
          if (d.outPhoto && d.outPhoto.length > 40000) d.outPhoto = "";
        });
      }
      return clone;
    } catch (_) { return docState; }
  }

  async function saveStateToIdb(docState) {
    try {
      if (!docState || typeof docState !== "object") return false;
      const db = await openIdb();
      const snap = JSON.parse(JSON.stringify(docState));
      const key = docState.pdfKey || SCRATCH_PDF_KEY;
      const record = { pdfKey: key, updatedAt: snap.updatedAt || Date.now(), state: snap };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        store.put(record, "state_latest");
        store.put(record, "state_doc_" + key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (_) { return false; }
  }

  async function loadStateFromIdb(pdfKey) {
    try {
      const db = await openIdb();
      const k = pdfKey ? ("state_doc_" + pdfKey) : "state_latest";
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(k);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) { return null; }
  }

  function saveDocToRegistry(docState) {
    if (!docState || !docState.pdfKey) return true;
    const key = docState.pdfKey;
    const hasContent = hasProjectContent(docState);
    // Avoid cluttering saved PDFs with an empty scratch canvas
    if (key === SCRATCH_PDF_KEY && !hasContent) return true;
    const map = getSavedDocsMap();
    const prev = map[key] || {};
    const nowTs = Date.now();
    docState.updatedAt = nowTs;
    map[key] = {
      pdfKey: key,
      pdfName: docState.pdfName || (key === SCRATCH_PDF_KEY ? "Lưới CAD mẫu" : "Bản PDF"),
      updatedAt: nowTs,
      regionCount: docState.regions ? docState.regions.length : 0,
      inkCount: docState.inks ? docState.inks.length : 0,
      pinCount: docState.pins ? docState.pins.length : 0,
      cloudPdfPath: docState.cloudPdfPath || prev.cloudPdfPath || null,
      cloudSyncedAt: prev.cloudSyncedAt || 0,
      updatedBy: prev.updatedBy || "",
      state: JSON.parse(JSON.stringify(docState))
    };
    if (safeLsSet(LS_DOCS_KEY, JSON.stringify(map))) return true;
    // Quota fallback on mobile: strip heavy base64 photos from secondary docs cache (full photos stay in IndexedDB + Cloud)
    map[key].state = stripHeavyPhotosForLsCache(docState);
    return safeLsSet(LS_DOCS_KEY, JSON.stringify(map));
  }

  async function savePdfBlob(arrayBuf, name, pdfKey) {
    try {
      const db = await openIdb();
      const key = pdfKey || computePdfKey(arrayBuf, name);
      const record = { pdfKey: key, data: arrayBuf, name: name, savedAt: Date.now() };
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        store.put(record, key);
        store.put(record, "current_pdf");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (_) { return false; }
  }

  async function loadPdfBlob(pdfKey) {
    try {
      const db = await openIdb();
      const readKey = (k) => new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(k);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      if (pdfKey && pdfKey !== SCRATCH_PDF_KEY) {
        const exact = await readKey(pdfKey);
        if (exact && exact.data) return exact;
      }
      if (!pdfKey) {
        return await readKey("current_pdf");
      }
      return null;
    } catch (_) { return null; }
  }

  async function deletePdfBlob(pdfKey) {
    try {
      const db = await openIdb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        if (pdfKey) store.delete(pdfKey);
        const curReq = store.get("current_pdf");
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (cur && cur.pdfKey === pdfKey) store.delete("current_pdf");
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      return true;
    } catch (_) { return false; }
  }

  function markDirty(auto = true) {
    isDirty = true;
    const dot = $("saveDot");
    if (dot) { dot.className = "status-dot dot-dirty"; }
    if (auto) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => persistState(false), 600);
    }
  }

  function persistState(showMsg, opts) {
    const o = opts || {};
    state.updatedAt = Date.now();
    // Always mirror full state (including high-res attendance photos) into IndexedDB (hundreds of MB quota on mobile)
    saveStateToIdb(state).catch(() => {});

    let okState = safeLsSet(LS_STATE_KEY, JSON.stringify(state));
    const okDoc = saveDocToRegistry(state);
    if (!okState) {
      // Mobile localStorage 5MB quota fallback: keep full photos in IndexedDB, save lightweight metadata in localStorage
      okState = safeLsSet(LS_STATE_KEY, JSON.stringify(stripHeavyPhotosForLsCache(state)));
    }

    isDirty = false;
    lastSavedAt = new Date();
    const dot = $("saveDot");
    if (dot) dot.className = "status-dot dot-saved";
    const info = $("autoSaveInfo");
    if (info) {
      const docLabel = state.pdfName ? ("[" + state.pdfName + "] ") : "";
      info.textContent = docLabel + "Đã lưu lúc " + lastSavedAt.toLocaleTimeString("vi-VN") +
        " · " + state.regions.length + " vùng, " + state.inks.length + " nét";
    }
    if (showMsg) {
      if (!okDoc) {
        showToast("Đã lưu vào bộ nhớ lớn IndexedDB (bộ nhớ nhanh trình duyệt sắp đầy)", 3600);
      } else {
        showToast("Đã lưu tự động gắn với bản vẽ hiện tại");
      }
    }
    if (isCloudReady() && cloudCfg.autoSync) {
      if (o.pushCloudNow) {
        clearTimeout(cloudPushTimer);
        cloudPushDoc(state, { silent: true }).catch(() => {});
      } else {
        scheduleCloudPush();
      }
    }
    return true;
  }

  function persistStateNow(opts) {
    clearTimeout(saveTimer);
    return persistState(false, Object.assign({ pushCloudNow: true }, opts || {}));
  }

  function cloneSnapshot() {
    return JSON.stringify({
      activeLayerId: state.activeLayerId,
      nextRegionSeq: state.nextRegionSeq,
      layers: state.layers,
      regions: state.regions,
      inks: state.inks,
      pins: state.pins
    });
  }

  function pushHistory() {
    historyStack.push(cloneSnapshot());
    if (historyStack.length > MAX_UNDO) historyStack.shift();
    redoStack = [];
    updateUndoRedoBtns();
  }

  function applySnapshot(snapStr) {
    const snap = JSON.parse(snapStr);
    state.activeLayerId = snap.activeLayerId;
    state.nextRegionSeq = snap.nextRegionSeq;
    state.layers = snap.layers;
    state.regions = snap.regions;
    state.inks = snap.inks;
    state.pins = snap.pins;
    selectedId = null;
    selectedType = null;
    renderAll();
    markDirty(true);
  }

  function updateUndoRedoBtns() {
    $("btnUndo").disabled = (draftPoints.length === 0 && historyStack.length === 0);
    $("btnRedo").disabled = (redoStack.length === 0);
  }

  function clearDraft() {
    draftPoints = [];
    draftStrokeMarks = [];
    rectStartWorld = null;
  }

  function doUndo() {
    if (draftPoints.length > 0) {
      if (draftStrokeMarks.length > 0) {
        const cutIdx = draftStrokeMarks.pop();
        draftPoints.length = Math.max(0, Math.min(draftPoints.length - 1, cutIdx));
      } else {
        draftPoints.pop();
      }
      if (draftPoints.length === 0) {
        rectStartWorld = null;
        draftStrokeMarks = [];
      }
      updatePolyBar();
      updateLassoBar();
      renderUiSvg();
      updateUndoRedoBtns();
      return;
    }
    if (historyStack.length === 0) return;
    redoStack.push(cloneSnapshot());
    const prev = historyStack.pop();
    applySnapshot(prev);
    updateUndoRedoBtns();
    showToast("Đã hoàn tác");
  }

  function doRedo() {
    if (redoStack.length === 0) return;
    historyStack.push(cloneSnapshot());
    const next = redoStack.pop();
    applySnapshot(next);
    updateUndoRedoBtns();
    showToast("Đã làm lại");
  }

  // =========================================================================
  // 2. GEOMETRY, MATH & UNITS
  // =========================================================================
  function getLayer(id) {
    return state.layers.find((l) => l.id === id) || state.layers[0];
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - state.view.panX) / state.view.zoom,
      y: (sy - state.view.panY) / state.view.zoom
    };
  }

  function worldToScreen(wx, wy) {
    return {
      x: wx * state.view.zoom + state.view.panX,
      y: wy * state.view.zoom + state.view.panY
    };
  }

  function stageLocalCoords(clientX, clientY) {
    const r = $("stage").getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  function polyAreaWorld(pts) {
    if (!pts || pts.length < 3) return 0;
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      sum += (a.x * b.y - b.x * a.y);
    }
    return Math.abs(sum) * 0.5;
  }

  function polyPerimeterWorld(pts) {
    if (!pts || pts.length < 2) return 0;
    let p = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      p += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return p;
  }

  function worldAreaToM2(areaWorld) {
    const mPerUnit = state.mmPerWorldPx / 1000;
    return areaWorld * mPerUnit * mPerUnit;
  }

  function worldLenToM(lenWorld) {
    return lenWorld * (state.mmPerWorldPx / 1000);
  }

  function polyCentroid(pts) {
    if (!pts || !pts.length) return { x: 0, y: 0 };
    let sx = 0, sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return { x: sx / pts.length, y: sy / pts.length };
  }

  function polyBbox(pts) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
  }

  function pointInPolygon(pt, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = ((yi > pt.y) !== (yj > pt.y)) &&
        (pt.x < (xj - xi) * (pt.y - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function nearestPointOnSegment(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    if (lenSq < 1e-6) return { x: a.x, y: a.y };
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
    return { x: a.x + t * abx, y: a.y + t * aby };
  }

  function applySnapAndOrtho(wpt, prevPt, forceOrtho, opts) {
    const o = opts || {};
    let x = wpt.x, y = wpt.y;
    let snapped = false;
    let snappedToStart = false;

    if (snapEnabled) {
      const tolWorld = 12 / state.view.zoom;
      let bestDist = tolWorld;
      let bestPt = null;

      // Priority snap to starting vertex of current draft when closing polygon / hybrid lasso
      if (o.allowStartSnap !== false && draftPoints.length >= 3 && (currentTool === "polygon" || currentTool === "lasso")) {
        const d0 = Math.hypot(draftPoints[0].x - x, draftPoints[0].y - y);
        if (d0 < (18 / state.view.zoom)) {
          x = draftPoints[0].x;
          y = draftPoints[0].y;
          snapped = true;
          snappedToStart = true;
        }
      }

      if (!snapped) {
        for (const reg of state.regions) {
          const lay = getLayer(reg.layerId);
          if (!lay || !lay.visible) continue;
          for (const v of reg.points) {
            const d = Math.hypot(v.x - x, v.y - y);
            if (d < bestDist) { bestDist = d; bestPt = { x: v.x, y: v.y }; }
          }
        }
        if (bestPt) {
          x = bestPt.x; y = bestPt.y; snapped = true;
        } else {
          let edgeDist = tolWorld * 0.7;
          for (const reg of state.regions) {
            const lay = getLayer(reg.layerId);
            if (!lay || !lay.visible) continue;
            const pts = reg.points;
            for (let i = 0; i < pts.length; i++) {
              const np = nearestPointOnSegment({ x, y }, pts[i], pts[(i + 1) % pts.length]);
              const d = Math.hypot(np.x - x, np.y - y);
              if (d < edgeDist) { edgeDist = d; bestPt = np; }
            }
          }
          if (bestPt) { x = bestPt.x; y = bestPt.y; snapped = true; }
        }
      }
    }

    if ((orthoLock || forceOrtho) && prevPt && !snappedToStart) {
      const dx = Math.abs(x - prevPt.x);
      const dy = Math.abs(y - prevPt.y);
      if (dx >= dy) y = prevPt.y;
      else x = prevPt.x;
    }

    return {
      x: Math.max(0, Math.min(state.worldW, x)),
      y: Math.max(0, Math.min(state.worldH, y)),
      snapped,
      snappedToStart
    };
  }

  function simplifyPolyline(pts, tol) {
    if (pts.length <= 2) return pts;
    const sqTol = tol * tol;
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = out[out.length - 1];
      const dx = pts[i].x - prev.x, dy = pts[i].y - prev.y;
      if (dx * dx + dy * dy >= sqTol) out.push(pts[i]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  function escapeXml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeHtml(str) { return escapeXml(str); }

  function sanitizeFilename(name) {
    return String(name || "layer").replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "layer";
  }

  // =========================================================================
  // 3. PDF.JS LOADER, VECTOR RENDERER & AUTO-CALIBRATION
  // =========================================================================
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Failed: " + src));
      document.head.appendChild(s);
    });
  }

  async function ensurePdfJs() {
    if (pdfjsReady && window.pdfjsLib) return true;
    for (const cdn of PDFJS_CDNS) {
      try {
        await loadScript(cdn.lib);
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = cdn.worker;
          pdfjsReady = true;
          return true;
        }
      } catch (_) { /* try fallback CDN */ }
    }
    return false;
  }

  async function ensurePdfLib() {
    if (pdflibReady && window.PDFLib && window.PDFLib.PDFDocument) return true;
    for (const src of PDFLIB_CDNS) {
      try {
        await loadScript(src);
        if (window.PDFLib && window.PDFLib.PDFDocument) {
          pdflibReady = true;
          return true;
        }
      } catch (_) { /* try fallback CDN */ }
    }
    return false;
  }

  async function getActivePdfArrayBuffer() {
    if (pdfArrayBuffer && pdfArrayBuffer.byteLength > 0) return pdfArrayBuffer;
    if (state && state.pdfKey && state.pdfKey !== SCRATCH_PDF_KEY) {
      const rec = await loadPdfBlob(state.pdfKey);
      if (rec && rec.data && rec.data.byteLength > 0) {
        pdfArrayBuffer = rec.data.slice(0);
        return pdfArrayBuffer;
      }
    }
    return null;
  }

  function drawFallbackCadGrid() {
    const c = $("pdfBaseCanvas");
    const targetScale = Math.min(1, MAX_BASE_CANVAS_DIM / Math.max(state.worldW, state.worldH));
    baseCanvasScale = targetScale;
    c.width = Math.round(state.worldW * targetScale);
    c.height = Math.round(state.worldH * targetScale);
    c.style.width = state.worldW + "px";
    c.style.height = state.worldH + "px";
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.save();
    ctx.scale(targetScale, targetScale);
    // Minor grid (100pt)
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    for (let x = 0; x <= state.worldW; x += 100) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, state.worldH); ctx.stroke();
    }
    for (let y = 0; y <= state.worldH; y += 100) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(state.worldW, y); ctx.stroke();
    }
    // Major grid (500pt)
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    for (let x = 0; x <= state.worldW; x += 500) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, state.worldH); ctx.stroke();
    }
    for (let y = 0; y <= state.worldH; y += 500) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(state.worldW, y); ctx.stroke();
    }
    // H2 reference outline
    ctx.strokeStyle = "#64748b";
    ctx.setLineDash([18, 12]);
    ctx.lineWidth = 4;
    ctx.strokeRect(state.h2Bbox.x, state.h2Bbox.y, state.h2Bbox.w, state.h2Bbox.h);
    ctx.setLineDash([]);
    ctx.fillStyle = "#64748b";
    ctx.font = "bold 46px sans-serif";
    ctx.fillText("LƯỚI CAD MẪU (NẠP FILE PDF ĐỂ DỰNG 100% VECTOR)", 220, 320);
    ctx.font = "bold 36px sans-serif";
    ctx.fillText("KHUNG THAM CHIẾU KHỐI H2", state.h2Bbox.x + 28, state.h2Bbox.y + 60);
    ctx.restore();

    const hr = $("pdfHiResCanvas");
    hr.width = 1; hr.height = 1;
    $("emptyBanner").classList.add("is-open");
  }

  async function renderPdfBase() {
    if (cadDoc && !pdfPage) { renderCadBase(); return; }
    if (!pdfPage) { drawFallbackCadGrid(); return; }
    const vp1 = pdfPage.getViewport({ scale: 1.0 });
    state.worldW = vp1.width;
    state.worldH = vp1.height;

    const maxDim = Math.max(vp1.width, vp1.height);
    baseCanvasScale = Math.min(1.5, MAX_BASE_CANVAS_DIM / maxDim);
    const vp = pdfPage.getViewport({ scale: baseCanvasScale });
    const c = $("pdfBaseCanvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    c.style.width = vp1.width + "px";
    c.style.height = vp1.height + "px";

    const ctx = c.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
    $("emptyBanner").classList.remove("is-open");
    scheduleHiResRender();
  }

  function scheduleHiResRender() {
    if (!pdfPage && !cadDoc) return;
    clearTimeout(hiResTimer);
    hiResTimer = setTimeout(() => renderVisibleHiResTile(), 160);
  }

  let hiResRenderTask = null;
  let hiResNonce = 0;
  async function renderVisibleHiResTile() {
    if (cadDoc && !pdfPage) { renderCadHiResTile(); return; }
    if (!pdfPage) return;
    const hr = $("pdfHiResCanvas");
    const stageRect = $("stage").getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const snapZoom = state.view.zoom;
    const snapPanX = state.view.panX;
    const snapPanY = state.view.panY;
    const effectiveScale = snapZoom * dpr;

    if (effectiveScale <= baseCanvasScale * 1.15 || stageRect.width < 10 || stageRect.height < 10) {
      hr.style.display = "none";
      return;
    }

    if (hiResRenderTask && hiResRenderTask.cancel) {
      try { hiResRenderTask.cancel(); } catch (_) {}
    }
    const myNonce = ++hiResNonce;

    // Render to an offscreen canvas first so #pdfHiResCanvas never flashes solid white mid-render
    const w = Math.max(1, Math.round(stageRect.width * dpr));
    const h = Math.max(1, Math.round(stageRect.height * dpr));
    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const offCtx = off.getContext("2d", { alpha: false });
    offCtx.fillStyle = "#ffffff";
    offCtx.fillRect(0, 0, w, h);

    const vp = pdfPage.getViewport({ scale: 1.0 });
    const renderCtx = {
      canvasContext: offCtx,
      viewport: vp,
      transform: [
        snapZoom * dpr, 0,
        0, snapZoom * dpr,
        snapPanX * dpr,
        snapPanY * dpr
      ]
    };

    try {
      hiResRenderTask = pdfPage.render(renderCtx);
      await hiResRenderTask.promise;
      if (myNonce !== hiResNonce) return;
      hr.width = w;
      hr.height = h;
      hr.style.display = "block";
      hr.style.width = (stageRect.width / snapZoom) + "px";
      hr.style.height = (stageRect.height / snapZoom) + "px";
      hr.style.left = (-snapPanX / snapZoom) + "px";
      hr.style.top = (-snapPanY / snapZoom) + "px";
      const ctx = hr.getContext("2d", { alpha: false });
      ctx.drawImage(off, 0, 0);
    } catch (_) { /* cancelled */ }
  }

  async function extractPdfTextAndAutoCalibrate(forceAuto = false) {
    if (!pdfPage) return;
    const tc = await pdfPage.getTextContent();
    const vp = pdfPage.getViewport({ scale: 1.0 });
    pdfTextCache = [];
    for (const item of tc.items) {
      const s = (item.str || "").trim();
      if (!s) continue;
      // Convert PDF coordinates to viewport top-left
      const tx = window.pdfjsLib.Util.transform(vp.transform, item.transform);
      const x = tx[4];
      const y = tx[5];
      pdfTextCache.push({ str: s, x, y, w: item.width || 0, h: Math.abs(item.height || 10) });
    }

    // Detect H2 BBox from X1-*, Y1-*, H2-PC*
    const x1Items = pdfTextCache.filter((t) => /^X1-\d+$/i.test(t.str));
    const y1Items = pdfTextCache.filter((t) => /^Y1-\d+$/i.test(t.str));
    const h2PcItems = pdfTextCache.filter((t) => /^H2-PC/i.test(t.str));

    if (h2PcItems.length >= 4) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const it of [...h2PcItems, ...x1Items, ...y1Items]) {
        if (it.x < minX) minX = it.x;
        if (it.y < minY) minY = it.y;
        if (it.x > maxX) maxX = it.x;
        if (it.y > maxY) maxY = it.y;
      }
      const bx = Math.max(0, minX - 60);
      const by = Math.max(0, minY - 60);
      state.h2Bbox = {
        x: bx,
        y: by,
        w: Math.max(100, Math.min(state.worldW - bx, (maxX - minX) + 120)),
        h: Math.max(100, Math.min(state.worldH - by, (maxY - minY) + 120))
      };
    }


    // Cross-check 3 Horizon canonical pairs
    const findExact = (label) => pdfTextCache.filter((t) => t.str.toUpperCase() === label.toUpperCase());
    const pairs = [];

    const x1_1 = findExact("X1-1")[0];
    const x1_22 = findExact("X1-22")[0];
    if (x1_1 && x1_22) {
      const dist = Math.hypot(x1_22.x - x1_1.x, x1_22.y - x1_1.y);
      if (dist > 100) pairs.push({ label: "X1-1 ↔ X1-22", realMm: 98105, distPt: dist, ratio: 98105 / dist });
    }

    const y1_17 = findExact("Y1-17")[0];
    const y1_1 = findExact("Y1-1")[0];
    if (y1_17 && y1_1) {
      const dist = Math.hypot(y1_1.x - y1_17.x, y1_1.y - y1_17.y);
      if (dist > 100) pairs.push({ label: "Y1-17 ↔ Y1-1", realMm: 71430, distPt: dist, ratio: 71430 / dist });
    }

    const y1List = findExact("Y1");
    const y14List = findExact("Y14");
    if (y1List.length && y14List.length) {
      // Pick pair sharing closest X coordinate
      let best = null;
      for (const a of y1List) {
        for (const b of y14List) {
          const dx = Math.abs(a.x - b.x);
          const dy = Math.abs(a.y - b.y);
          if (dx < 25 && dy > 100 && (!best || dx < best.dx)) {
            best = { dx, dy };
          }
        }
      }
      if (best) pairs.push({ label: "Y14 ↔ Y1", realMm: 73800, distPt: best.dy, ratio: 73800 / best.dy });
    }

    state.autoCalPairs = pairs;
    const isManualScale = state.scaleSource && (state.scaleSource.indexOf("Chỉnh tay") === 0 || state.scaleSource.indexOf("Hiệu chuẩn 2 điểm") === 0);
    if (pairs.length > 0 && (forceAuto || !isManualScale)) {
      const sorted = pairs.map((p) => p.ratio).sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      const valid = pairs.filter((p) => Math.abs(p.ratio - med) / med <= 0.1);
      const avg = valid.reduce((s, p) => s + p.ratio, 0) / valid.length;
      state.mmPerWorldPx = avg;
      state.scaleSource = "Tự động PDF (" + valid.length + " cặp trục)";
      showToast("Đã tự hiệu chuẩn tỉ lệ: 1pt = " + avg.toFixed(2) + " mm (" + valid.length + " cặp trục)");
    }
    updateScaleStrip();
    renderAutoCalReport();
  }

  function renderAutoCalReport() {
    const box = $("autoCalReport");
    if (!box) return;
    if (!state.autoCalPairs || state.autoCalPairs.length === 0) {
      box.innerHTML = "Đang dùng: <strong>1pt = " + state.mmPerWorldPx.toFixed(4) +
        " mm</strong> (" + escapeHtml(state.scaleSource) + ").";
      return;
    }
    let html = "<strong>Kết quả đối chiếu chéo từ vector PDF:</strong><br>";
    for (const p of state.autoCalPairs) {
      const diffPct = Math.abs(p.ratio - state.mmPerWorldPx) / state.mmPerWorldPx * 100;
      html += "• " + escapeHtml(p.label) + " = " + p.realMm.toLocaleString("vi-VN") +
        " mm / " + p.distPt.toFixed(1) + " pt → <strong>" + p.ratio.toFixed(4) +
        " mm/pt</strong> (lệch " + diffPct.toFixed(2) + "%)<br>";
    }
    html += "<span style='color:#22c55e;'>Hệ số khóa: 1pt = " + state.mmPerWorldPx.toFixed(4) + " mm</span>";
    box.innerHTML = html;
    $("manualMmInput").value = state.mmPerWorldPx.toFixed(4);
  }

  async function loadPdfBufferInternal(arrayBuf, fileName, opts) {
    const options = opts || {};
    const okLib = await ensurePdfJs();
    if (!okLib) {
      throw new Error("Không tải được PDF.js (cần mạng để tải CDN). Kiểm tra kết nối internet.");
    }

    // 1) Save current workspace before switching so no color layers are ever lost
    clearTimeout(saveTimer);
    if (state && (state.pdfKey !== SCRATCH_PDF_KEY || state.regions.length > 0 || state.inks.length > 0 || state.pins.length > 0)) {
      persistState(false);
    }

    // 2) Parse incoming PDF first (if corrupt, current workspace remains untouched)
    const newKey = computePdfKey(arrayBuf, fileName);
    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuf.slice(0) });
    const nextDoc = await loadingTask.promise;
    const nextPage = await nextDoc.getPage(1);

    pdfDoc = nextDoc;
    pdfPage = nextPage;
    pdfArrayBuffer = arrayBuf.slice(0);
    const displayName = fileName || "document.pdf";

    // 3) Reset transient drawing & search states
    historyStack = [];
    redoStack = [];
    selectedId = null;
    selectedType = null;
    clearDraft();
    hoverWorld = null;
    searchHits = [];
    searchIndex = -1;
    cal2PtMode = false;
    $("searchCount").textContent = "0";

    // 4) Resolve workspace bound to this exact PDF
    const isSamePdf = (state.pdfKey === newKey);
    const savedDocs = getSavedDocsMap();
    const savedEntry = savedDocs[newKey];
    let restoredExisting = false;
    let hasSavedView = false;

    if (isSamePdf) {
      state.pdfName = displayName;
    } else if (savedEntry && savedEntry.state && Array.isArray(savedEntry.state.layers) && savedEntry.state.layers.length > 0) {
      const res = normalizeProjectState(savedEntry.state);
      state = res.normalized;
      state.pdfKey = newKey;
      state.pdfName = displayName;
      hasSavedView = res.hasValidView;
      restoredExisting = true;
    } else {
      state = createFreshPdfState(newKey, displayName);
    }

    $("pdfNameChip").textContent = displayName;
    $("pdfNameChip").title = displayName;
    $("btnPdfText").textContent = "Đổi PDF";

    await renderPdfBase();
    await extractPdfTextAndAutoCalibrate(!restoredExisting && !isSamePdf);
    await savePdfBlob(arrayBuf, displayName, newKey);

    updateDarkBtn();
    updateSpenUiFromState();
    updateLabelBtn();
    updateScaleStrip();
    updatePolyBar();
    updateCrosshairUi();

    if ((restoredExisting || isSamePdf) && hasSavedView) {
      applyViewTransform();
    } else {
      zoomFit();
    }
    renderAll();
    persistState(false);

    if ($("modalSave") && $("modalSave").classList.contains("is-open")) {
      renderSavedDocs();
      renderCheckpoints();
    }

    if (!options.silentToast) {
      if (isSamePdf) {
        showToast("Đã nạp lại đúng bản PDF: " + displayName + " (" + state.regions.length + " vùng)");
      } else if (restoredExisting) {
        showToast("Đã mở lại PDF: " + displayName + " (khôi phục " + state.regions.length + " vùng màu)", 3400);
      } else {
        showToast("Đã nạp PDF mới: " + displayName + " (bản sạch — màu bản cũ đã lưu riêng)", 3600);
      }
    }
  }

  async function handlePdfFile(file) {
    if (!file) return;
    const lower = String(file.name || "").toLowerCase();
    try {
      const buf = await file.arrayBuffer();
      if (lower.endsWith(".dxf") || lower.endsWith(".dfx")) {
        showToast("Đang nạp bản vẽ AutoCAD DXF (offline 1:1 mm)...", 3500);
        await loadCadBufferInternal(buf, file.name, "dxf");
        return;
      }
      if (lower.endsWith(".dwg")) {
        showToast("Đang giải mã bản vẽ AutoCAD DWG (WASM)...", 4500);
        await loadCadBufferInternal(buf, file.name, "dwg");
        return;
      }
      cadDoc = null;
      cadRawSource = null;
      if ($("cadBlockSelect")) $("cadBlockSelect").style.display = "none";
      showToast("Đang nạp file PDF vector...", 4000);
      await loadPdfBufferInternal(buf, file.name);
    } catch (err) {
      showToast("Lỗi đọc bản vẽ: " + (err && err.message ? err.message : "không xác định"), 5000);
    }
  }

  // =========================================================================
  // 4. VIEWPORT & TRANSFORM
  // =========================================================================
  function applyViewTransform() {
    const wrap = $("baseLayerWrap");
    wrap.style.transform = "translate(" + state.view.panX + "px, " + state.view.panY + "px) scale(" + state.view.zoom + ")";
    $("zoomReadout").textContent = Math.round(state.view.zoom * 100) + "%";
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (state.view.zoom * dpr <= baseCanvasScale * 1.15) {
      $("pdfHiResCanvas").style.display = "none";
    }
    renderOverlaySvg();
    renderUiSvg();
    updateLoupe();
    scheduleHiResRender();
  }

  function zoomAt(screenX, screenY, factor) {
    const oldZoom = state.view.zoom;
    const newZoom = Math.max(0.08, Math.min(8, oldZoom * factor));
    const wx = (screenX - state.view.panX) / oldZoom;
    const wy = (screenY - state.view.panY) / oldZoom;
    state.view.zoom = newZoom;
    state.view.panX = screenX - wx * newZoom;
    state.view.panY = screenY - wy * newZoom;
    applyViewTransform();
  }

  function zoomToWorldBox(box, padPx = 16) {
    const r = $("stage").getBoundingClientRect();
    const availW = Math.max(40, r.width - padPx * 2);
    const availH = Math.max(40, r.height - padPx * 2);
    const z = Math.max(0.08, Math.min(6, Math.min(availW / box.w, availH / box.h)));
    state.view.zoom = z;
    state.view.panX = (r.width - box.w * z) * 0.5 - box.x * z;
    state.view.panY = (r.height - box.h * z) * 0.5 - box.y * z;
    applyViewTransform();
  }

  function zoomFit() {
    zoomToWorldBox({ x: 0, y: 0, w: state.worldW, h: state.worldH }, 12);
  }

  function zoomH2() {
    zoomToWorldBox(state.h2Bbox, 18);
    showToast("Đã zoom tới Khối H2");
  }

  function updateScaleStrip() {
    $("scaleLabel").textContent = "Tỉ lệ: 1pt = " + state.mmPerWorldPx.toFixed(2) + " mm (" + state.scaleSource + ")";
  }

  // =========================================================================
  // 5. SVG OVERLAY RENDERING (HATCH PATTERNS, REGIONS, INK, PINS, LABELS)
  // =========================================================================
  function buildSvgPatternDefs(layers) {
    const inv = (1 / Math.max(0.12, Math.min(4, state.view.zoom || 1))).toFixed(3);
    let defs = "<defs>";
    for (const l of layers) {
      const col = l.color;
      const safeId = escapeXml(l.id);
      defs +=
        '<pattern id="pat_' + safeId + '_hatch45" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="scale(' + inv + ') rotate(45)">' +
          '<rect width="16" height="16" fill="' + col + '" fill-opacity="0.18"/>' +
          '<line x1="0" y1="0" x2="0" y2="16" stroke="' + col + '" stroke-width="5" stroke-opacity="0.72"/>' +
        '</pattern>' +
        '<pattern id="pat_' + safeId + '_hatch135" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="scale(' + inv + ') rotate(135)">' +
          '<rect width="16" height="16" fill="' + col + '" fill-opacity="0.18"/>' +
          '<line x1="0" y1="0" x2="0" y2="16" stroke="' + col + '" stroke-width="5" stroke-opacity="0.72"/>' +
        '</pattern>' +
        '<pattern id="pat_' + safeId + '_cross" patternUnits="userSpaceOnUse" width="18" height="18" patternTransform="scale(' + inv + ')">' +
          '<rect width="18" height="18" fill="' + col + '" fill-opacity="0.12"/>' +
          '<path d="M0,0 L18,18 M18,0 L0,18" stroke="' + col + '" stroke-width="2.5" stroke-opacity="0.72"/>' +
        '</pattern>' +
        '<pattern id="pat_' + safeId + '_dots" patternUnits="userSpaceOnUse" width="16" height="16" patternTransform="scale(' + inv + ')">' +
          '<rect width="16" height="16" fill="' + col + '" fill-opacity="0.12"/>' +
          '<circle cx="8" cy="8" r="3.4" fill="' + col + '" fill-opacity="0.78"/>' +
        '</pattern>';
    }
    defs += "</defs>";
    return defs;
  }

  function fillAttrFor(layer, patternKey) {
    const pat = patternKey || layer.pattern || "solid";
    if (pat === "none") return { fill: "none", fillOpacity: 0 };
    if (pat === "solid") return { fill: layer.color, fillOpacity: layer.opacity };
    return { fill: "url(#pat_" + escapeXml(layer.id) + "_" + pat + ")", fillOpacity: Math.min(1, layer.opacity + 0.35) };
  }


  function renderOverlaySvg() {
    const svg = $("overlaySvg");
    svg.setAttribute("class", (state.blendMode === "screen" || state.darkCad) ? "blend-screen" : "blend-multiply");

    const layerMap = new Map(state.layers.map((l) => [l.id, l]));
    let html = buildSvgPatternDefs(state.layers);
    html += '<g transform="translate(' + state.view.panX + ',' + state.view.panY + ') scale(' + state.view.zoom + ')">';

    for (const reg of state.regions) {
      const layer = layerMap.get(reg.layerId);
      if (!layer || !layer.visible || !reg.points || reg.points.length < 3) continue;
      const ptsStr = reg.points.map((p) => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
      const f = fillAttrFor(layer, reg.pattern);
      html += '<polygon points="' + ptsStr + '" fill="' + f.fill + '" fill-opacity="' + f.fillOpacity +
        '" stroke="' + layer.color + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>';
    }

    // Handwritten / Freehand inks
    for (const ink of state.inks) {
      const layer = layerMap.get(ink.layerId);
      if (!layer || !layer.visible || !ink.points || ink.points.length < 2) continue;
      if (state.spen.pressureSmooth && ink.points.some((p) => p.p && Math.abs(p.p - 0.5) > 0.05)) {
        // Variable width segments
        for (let i = 0; i < ink.points.length - 1; i++) {
          const a = ink.points[i], b = ink.points[i + 1];
          const pr = ((a.p || 0.5) + (b.p || 0.5)) * 0.5;
          const sw = Math.max(1, (ink.width || 6) * (0.4 + pr * 1.4));
          html += '<line x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) +
            '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) +
            '" stroke="' + escapeXml(ink.color || layer.color) + '" stroke-width="' + sw.toFixed(1) +
            '" stroke-linecap="round" stroke-opacity="' + Math.min(1, layer.opacity + 0.45) + '"/>';
        }
      } else {
        const d = ink.points.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
        html += '<path d="' + d + '" fill="none" stroke="' + escapeXml(ink.color || layer.color) +
          '" stroke-width="' + (ink.width || 6) + '" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="' +
          Math.min(1, layer.opacity + 0.45) + '"/>';
      }
    }

    html += "</g>";
    svg.innerHTML = html;
  }

  function renderUiSvg() {
    const svg = $("uiSvg");
    const layerMap = new Map(state.layers.map((l) => [l.id, l]));
    let html = "";

    // Labels (OFF by default — fixes IMG_0392!)
    if (state.labelMode !== "off") {
      for (const reg of state.regions) {
        const layer = layerMap.get(reg.layerId);
        if (!layer || !layer.visible || reg.points.length < 3) continue;
        const bb = polyBbox(reg.points);
        const sw = bb.w * state.view.zoom;
        const sh = bb.h * state.view.zoom;
        if (state.labelMode === "compact" && (sw < 54 || sh < 28)) continue;
        const c = worldToScreen(polyCentroid(reg.points).x, polyCentroid(reg.points).y);
        const area = worldAreaToM2(polyAreaWorld(reg.points));
        const txt = state.labelMode === "full"
          ? reg.name + " · " + area.toFixed(1) + " m²"
          : area.toFixed(1) + " m²";
        const w = Math.max(40, txt.length * 6.5 + 10);
        html += '<g transform="translate(' + c.x.toFixed(1) + ',' + c.y.toFixed(1) + ')">' +
          '<rect x="' + (-w / 2).toFixed(1) + '" y="-10" width="' + w.toFixed(1) + '" height="19" rx="5" fill="rgba(15,23,42,0.82)" stroke="' + layer.color + '" stroke-width="1"/>' +
          '<text x="0" y="3" text-anchor="middle" fill="#fff" font-size="10.5" font-weight="600" font-family="sans-serif">' + escapeXml(txt) + '</text>' +
        '</g>';
      }
    }

    // Text Pins (supports multi-line notes & sm/md/lg font sizes — v2.0.14)
    for (const pin of state.pins) {
      const layer = layerMap.get(pin.layerId);
      if (!layer || !layer.visible) continue;
      const s = worldToScreen(pin.x, pin.y);
      const isSel = (selectedType === "pin" && selectedId === pin.id);
      const box = measurePinBox(pin);
      let tspans = "";
      for (let li = 0; li < box.lines.length; li++) {
        const ty = (-box.h + box.padY + box.fontSize + li * box.lineH).toFixed(1);
        tspans += '<text x="' + box.padX + '" y="' + ty + '" fill="#fff" font-size="' + box.fontSize + '" font-weight="600" font-family="sans-serif">' + escapeXml(box.lines[li]) + '</text>';
      }
      html += '<g transform="translate(' + s.x.toFixed(1) + ',' + s.y.toFixed(1) + ')">' +
        '<rect x="0" y="' + (-box.h).toFixed(1) + '" width="' + box.w.toFixed(1) + '" height="' + box.h.toFixed(1) + '" rx="6" fill="' + (isSel ? "#0284c7" : "#0f172a") +
        '" fill-opacity="0.92" stroke="' + layer.color + '" stroke-width="' + (isSel ? 2.5 : 1.5) + '"/>' +
        '<circle cx="0" cy="0" r="4" fill="' + layer.color + '" stroke="#fff" stroke-width="1.2"/>' +
        tspans +
      '</g>';
    }

    // Selected Region Vertex Editor Handles
    if (selectedType === "region" && selectedId) {
      const reg = state.regions.find((r) => r.id === selectedId);
      if (reg) {
        const ptsS = reg.points.map((p) => worldToScreen(p.x, p.y));
        const dStr = ptsS.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ") + " Z";
        html += '<path d="' + dStr + '" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="6 4"/>';
        // Midpoint + handles
        for (let i = 0; i < ptsS.length; i++) {
          const a = ptsS[i], b = ptsS[(i + 1) % ptsS.length];
          if (Math.hypot(b.x - a.x, b.y - a.y) > 36) {
            const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
            html += '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="6" fill="#0f172a" stroke="#38bdf8" stroke-width="1.5"/>' +
              '<text x="' + mx.toFixed(1) + '" y="' + (my + 3.5).toFixed(1) + '" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="700">+</text>';
          }
        }
        // Vertex handles
        for (const p of ptsS) {
          html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="8" fill="#ffffff" stroke="#0284c7" stroke-width="2.5"/>';
        }
      }
    }

    // PDF Text Search Highlights
    if (searchHits.length > 0) {
      searchHits.forEach((h, idx) => {
        const s = worldToScreen(h.x, h.y);
        const isCur = idx === searchIndex;
        html += '<circle cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + (isCur ? 18 : 11) +
          '" fill="' + (isCur ? "rgba(239,68,68,0.28)" : "rgba(245,158,11,0.22)") +
          '" stroke="' + (isCur ? "#ef4444" : "#f59e0b") + '" stroke-width="2.5"/>';
      });
    }

    // Active Draft Polygon / Rect / Measure / Lasso
    const activeLayer = getLayer(state.activeLayerId);
    if (draftPoints.length > 0) {
      const ptsS = draftPoints.map((p) => worldToScreen(p.x, p.y));
      const strokeCol = currentTool === "measure" ? "#ef4444" : (activeLayer ? activeLayer.color : "#38bdf8");

      if (currentTool === "rect" && draftPoints.length === 1 && hoverWorld) {
        const b = worldToScreen(hoverWorld.x, hoverWorld.y);
        const a = ptsS[0];
        const rx = Math.min(a.x, b.x), ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x), rh = Math.abs(b.y - a.y);
        html += '<rect x="' + rx.toFixed(1) + '" y="' + ry.toFixed(1) + '" width="' + rw.toFixed(1) +
          '" height="' + rh.toFixed(1) + '" fill="' + strokeCol + '" fill-opacity="0.22" stroke="' + strokeCol +
          '" stroke-width="2" stroke-dasharray="5 4"/>';
      } else {
        const dStr = ptsS.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");
        html += '<path d="' + dStr + '" fill="' + (currentTool === "measure" ? "none" : strokeCol) +
          '" fill-opacity="0.18" stroke="' + strokeCol + '" stroke-width="2.4" stroke-linejoin="round"/>';
        const isStraightDraft = (currentTool === "polygon" || currentTool === "measure" || (currentTool === "lasso" && state.lassoMode === "straight"));
        if (hoverWorld && isStraightDraft && !(gestureState && gestureState.mode === "lasso_free")) {
          const last = ptsS[ptsS.length - 1];
          const cur = worldToScreen(hoverWorld.x, hoverWorld.y);
          html += '<line x1="' + last.x.toFixed(1) + '" y1="' + last.y.toFixed(1) +
            '" x2="' + cur.x.toFixed(1) + '" y2="' + cur.y.toFixed(1) +
            '" stroke="' + strokeCol + '" stroke-width="1.8" stroke-dasharray="5 4"/>';
        }
      }

      if (currentTool === "lasso") {
        const lastIdx = ptsS.length - 1;
        const nearStart = ptsS.length >= 3 && (
          (hoverWorld && hoverWorld.snappedToStart) ||
          (gestureState && gestureState.mode === "lasso_free" && Math.hypot(ptsS[lastIdx].x - ptsS[0].x, ptsS[lastIdx].y - ptsS[0].y) < 34)
        );
        ptsS.forEach((p, idx) => {
          const rawPt = draftPoints[idx];
          if (idx === 0) {
            html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (nearStart ? 12 : 9) +
              '" fill="#22c55e" fill-opacity="' + (nearStart ? "0.95" : "0.85") + '" stroke="' + (nearStart ? "#ffffff" : strokeCol) + '" stroke-width="2.2"/>';
          } else if (idx === lastIdx || (rawPt && rawPt.anchor)) {
            html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (idx === lastIdx ? 6.5 : 5) +
              '" fill="#ffffff" stroke="' + strokeCol + '" stroke-width="2"/>';
          }
        });
      } else if (currentTool !== "ink") {
        ptsS.forEach((p, idx) => {
          html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (idx === 0 ? 9 : 6) +
            '" fill="' + (idx === 0 ? "#22c55e" : "#ffffff") + '" stroke="' + strokeCol + '" stroke-width="2"/>';
        });
      }

      // Live Measure segment length readout
      if (currentTool === "measure" && draftPoints.length >= 2) {
        const totalM = worldLenToM(polyPerimeterWorld(draftPoints) -
          Math.hypot(draftPoints[0].x - draftPoints[draftPoints.length - 1].x, draftPoints[0].y - draftPoints[draftPoints.length - 1].y));
        const lastS = ptsS[ptsS.length - 1];
        html += '<rect x="' + (lastS.x + 8).toFixed(1) + '" y="' + (lastS.y - 24).toFixed(1) +
          '" width="104" height="20" rx="5" fill="rgba(15,23,42,0.9)" stroke="#ef4444"/>' +
          '<text x="' + (lastS.x + 14).toFixed(1) + '" y="' + (lastS.y - 10).toFixed(1) +
          '" fill="#fff" font-size="11" font-weight="700">' + totalM.toFixed(2) + ' m</text>';
      }
    }

    // Air View hover preview dot (S Pen or mouse)
    if (hoverWorld && (detectedPen || state.spen.preset === "spen" || !isTouchCrosshairActive()) && currentTool !== "pan") {
      const s = worldToScreen(hoverWorld.x, hoverWorld.y);
      html += '<circle cx="' + s.x.toFixed(1) + '" cy="' + s.y.toFixed(1) + '" r="' + (hoverWorld.snapped ? 8 : 4) +
        '" fill="' + (hoverWorld.snapped ? "rgba(34,197,94,0.35)" : "none") +
        '" stroke="' + (hoverWorld.snapped ? "#22c55e" : "#0284c7") + '" stroke-width="1.8"/>';
    }

    svg.innerHTML = html;
  }

  function isTouchCrosshairActive() {
    const isStraightLasso = (currentTool === "lasso" && state.lassoMode === "straight");
    const drawTools = ["polygon", "rect", "measure"];
    if (!drawTools.includes(currentTool) && !isStraightLasso && !cal2PtMode) return false;
    if (state.spen.aimMode === "on") return true;
    if (state.spen.aimMode === "off") return false;
    if (state.spen.preset === "spen") return false;
    if (detectedPen && state.spen.preset === "auto") return false;
    return window.innerWidth <= 900 || ("ontouchstart" in window && navigator.maxTouchPoints > 0);
  }

  function updateCrosshairUi() {
    const on = isTouchCrosshairActive();
    $("crosshairOverlay").classList.toggle("is-open", on);
    $("loupeWrap").classList.toggle("is-open", on);
    $("aimActionBar").classList.toggle("is-open", on && !selectedId);
    if (on) {
      updateHoverFromCenter();
      updateLoupe();
    }
  }

  function updateHoverFromCenter() {
    const r = $("stage").getBoundingClientRect();
    const raw = screenToWorld(r.width * 0.5, r.height * 0.5);
    const prev = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
    hoverWorld = applySnapAndOrtho(raw, prev, false);
    $("coordLabel").textContent = "X: " + worldLenToM(hoverWorld.x).toFixed(1) + " m · Y: " + worldLenToM(hoverWorld.y).toFixed(1) + " m";
  }

  function updateLoupe() {
    if (!$("loupeWrap").classList.contains("is-open")) return;
    const loupe = $("loupeCanvas");
    const ctx = loupe.getContext("2d");
    const size = 108;
    ctx.fillStyle = state.darkCad ? "#0a0f18" : "#ffffff";
    ctx.fillRect(0, 0, size, size);

    const r = $("stage").getBoundingClientRect();
    const cx = r.width * 0.5;
    const cy = r.height * 0.5;
    const wCenter = screenToWorld(cx, cy);
    const mag = 3;
    const srcW = (size / (state.view.zoom * mag)) * baseCanvasScale;
    const srcH = (size / (state.view.zoom * mag)) * baseCanvasScale;
    const sx = wCenter.x * baseCanvasScale - srcW * 0.5;
    const sy = wCenter.y * baseCanvasScale - srcH * 0.5;

    try {
      ctx.save();
      if (state.darkCad && "filter" in ctx) {
        ctx.filter = "invert(0.92) hue-rotate(180deg) contrast(1.06)";
      }
      ctx.drawImage($("pdfBaseCanvas"), sx, sy, srcW, srcH, 0, 0, size, size);
      ctx.restore();
    } catch (_) {}

    // Reticle inside loupe
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(size * 0.5 - 12, size * 0.5); ctx.lineTo(size * 0.5 + 12, size * 0.5);
    ctx.moveTo(size * 0.5, size * 0.5 - 12); ctx.lineTo(size * 0.5, size * 0.5 + 12);
    ctx.stroke();
  }

  // =========================================================================
  // 6. POINTER EVENTS & S PEN (GALAXY NOTE 10+)
  // =========================================================================
  function shouldIgnoreTouchForDraw(e) {
    if (e.pointerType !== "touch") return false;
    if (state.spen.preset === "spen") return true;
    if (state.spen.preset === "touch_pc") return false;
    return state.spen.onlyPenDraw || (detectedPen && state.spen.preset === "auto");
  }

  function isBarrelPressed(e) {
    return (e.pointerType === "pen") && (((e.buttons || 0) & 32) === 32 || e.button === 5);
  }

  function commitPoint(wpt) {
    if (cal2PtMode) {
      draftPoints.push({ x: wpt.x, y: wpt.y });
      if (draftPoints.length === 2) {
        const dist = Math.hypot(draftPoints[1].x - draftPoints[0].x, draftPoints[1].y - draftPoints[0].y);
        if (dist > 5) {
          state.mmPerWorldPx = calTargetMm / dist;
          state.scaleSource = "Hiệu chuẩn 2 điểm (" + calTargetMm.toLocaleString("vi-VN") + " mm)";
          updateScaleStrip();
          markDirty(true);
          showToast("Đã hiệu chuẩn: 1pt = " + state.mmPerWorldPx.toFixed(4) + " mm");
        }
        clearDraft();
        cal2PtMode = false;
        setTool("pan");
      } else {
        showToast("Đã chốt điểm 1 — chọn điểm thứ 2");
        updatePolyBar();
        renderUiSvg();
      }
      return;
    }

    if (currentTool === "polygon" || (currentTool === "lasso" && state.lassoMode === "straight")) {
      if (draftPoints.length >= 3) {
        const firstS = worldToScreen(draftPoints[0].x, draftPoints[0].y);
        const curS = worldToScreen(wpt.x, wpt.y);
        if (wpt.snappedToStart || Math.hypot(curS.x - firstS.x, curS.y - firstS.y) < 22) {
          finishPolygon();
          return;
        }
      }
      draftStrokeMarks.push(draftPoints.length);
      draftPoints.push({ x: wpt.x, y: wpt.y, anchor: true });
      updatePolyBar();
      updateLassoBar();
      renderUiSvg();
      updateUndoRedoBtns();
      return;
    }

    if (currentTool === "rect") {
      if (!rectStartWorld) {
        rectStartWorld = { x: wpt.x, y: wpt.y };
        draftPoints = [{ x: wpt.x, y: wpt.y }];
        updatePolyBar();
        renderUiSvg();
      } else {
        const p1 = rectStartWorld;
        const p2 = wpt;
        if (Math.abs(p2.x - p1.x) > 3 && Math.abs(p2.y - p1.y) > 3) {
          createRegion([
            { x: p1.x, y: p1.y },
            { x: p2.x, y: p1.y },
            { x: p2.x, y: p2.y },
            { x: p1.x, y: p2.y }
          ]);
        }
        clearDraft();
        updatePolyBar();
        renderUiSvg();
      }
      return;
    }

    if (currentTool === "measure") {
      draftPoints.push({ x: wpt.x, y: wpt.y });
      updatePolyBar();
      renderUiSvg();
      return;
    }
  }

  function createRegion(pts) {
    if (!pts || pts.length < 3) return;
    pushHistory();
    const reg = {
      id: "reg_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      name: "Vùng " + state.nextRegionSeq++,
      layerId: state.activeLayerId,
      pattern: state.autoFill ? state.activePattern : "none",
      points: pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }))
    };
    const targetLay = getLayer(reg.layerId);
    if (targetLay && !targetLay.visible) targetLay.visible = true;
    state.regions.push(reg);
    renderOverlaySvg();
    renderUiSvg();
    renderColorRow();
    markDirty(true);
    const area = worldAreaToM2(polyAreaWorld(reg.points));
    showToast("Đã tạo " + reg.name + " (" + area.toFixed(1) + " m²)");
    if (pendingRebarAfterDraw) {
      pendingRebarAfterDraw = false;
      selectedType = "region";
      selectedId = reg.id;
      setTool("pan");
      openRebarTakeoffModal(reg.id);
    }
  }

  function finishPolygon() {
    if (draftPoints.length < 3) {
      showToast("Cần ít nhất 3 điểm để khép vùng");
      return;
    }
    const pts = draftPoints.slice();
    clearDraft();
    createRegion(pts);
    updatePolyBar();
    updateLassoBar();
    updateUndoRedoBtns();
  }

  function hitTestRegion(wpt) {
    for (let i = state.regions.length - 1; i >= 0; i--) {
      const reg = state.regions[i];
      const layer = getLayer(reg.layerId);
      if (!layer || !layer.visible) continue;
      if (pointInPolygon(wpt, reg.points)) return reg;
    }
    return null;
  }

  function pinFontMetrics(sizeKey) {
    if (sizeKey === "sm") return { fontSize: 11, lineH: 15, charW: 6.4, padX: 8, padY: 5 };
    if (sizeKey === "lg") return { fontSize: 16, lineH: 21, charW: 9.2, padX: 10, padY: 6 };
    return { fontSize: 13, lineH: 17, charW: 7.4, padX: 9, padY: 5 };
  }

  function pinStatusPrefix(st) {
    if (st === "open") return "🔴 ";
    if (st === "fixing") return "🟡 ";
    if (st === "done") return "🟢 ";
    return "";
  }

  function pinDisplayLines(pin) {
    const rawLines = String((pin && pin.text) || "").split(/\r?\n/).map((ln) => ln.slice(0, 60));
    const lines = rawLines.length ? rawLines.slice(0, 8) : [""];
    const pref = pinStatusPrefix(pin && pin.status);
    const pCnt = (pin && Array.isArray(pin.photos)) ? pin.photos.length : 0;
    const photoTag = pCnt > 0 ? (" 📷" + pCnt) : "";
    if (pref) lines[0] = pref + lines[0];
    if (photoTag) lines[0] = lines[0] + photoTag;
    return lines;
  }

  function measurePinBox(pin) {
    const m = pinFontMetrics(pin && pin.fontSize);
    const lines = pinDisplayLines(pin);
    let maxLen = 4;
    for (const ln of lines) if (ln.length > maxLen) maxLen = ln.length;
    const w = Math.min(360, Math.max(58, maxLen * m.charW + m.padX * 2));
    const h = lines.length * m.lineH + m.padY * 2;
    return { ...m, lines, w, h };
  }

  function hitTestPin(spt) {
    for (let i = state.pins.length - 1; i >= 0; i--) {
      const pin = state.pins[i];
      const layer = getLayer(pin.layerId);
      if (!layer || !layer.visible) continue;
      const ps = worldToScreen(pin.x, pin.y);
      const box = measurePinBox(pin);
      if (spt.x >= ps.x - 10 && spt.x <= ps.x + box.w + 10 && spt.y >= ps.y - box.h - 10 && spt.y <= ps.y + 10) return pin;
    }
    return null;
  }

  function bindStageEvents() {
    const stage = $("stage");

    stage.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.pointerType === "pen") {
        detectedPen = true;
        updateSpenBadge();
        updateCrosshairUi();
      }
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      const spt = stageLocalCoords(e.clientX, e.clientY);
      activePointers.set(e.pointerId, { x: spt.x, y: spt.y, type: e.pointerType });

      // Barrel button shortcuts on S Pen
      if (isBarrelPressed(e)) {
        if (state.spen.barrelAction === "undo") { doUndo(); return; }
        if (state.spen.barrelAction === "erase") {
          const hit = hitTestRegion(screenToWorld(spt.x, spt.y));
          if (hit) {
            pushHistory();
            state.regions = state.regions.filter((r) => r.id !== hit.id);
            renderOverlaySvg(); renderUiSvg(); renderColorRow(); markDirty(true);
            showToast("Tẩy nhanh: đã xóa " + hit.name);
          }
          return;
        }
      }

      // Two-finger pinch/pan always works in every tool
      if (activePointers.size === 2) {
        if (gestureState && gestureState.mode === "lasso_free") {
          draftPoints.length = gestureState.startIndex;
          draftStrokeMarks.pop();
          updateLassoBar();
          renderUiSvg();
        }
        const pts = Array.from(activePointers.values());
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        gestureState = {
          mode: "pinch",
          startZoom: state.view.zoom,
          startPanX: state.view.panX,
          startPanY: state.view.panY,
          startMidX: midX,
          startMidY: midY,
          startDist: dist
        };
        return;
      }

      const wRaw = screenToWorld(spt.x, spt.y);
      const touchAsPan = shouldIgnoreTouchForDraw(e);

      // Force Pan when tool=pan OR palm-rejection active on touch
      if (currentTool === "pan" || (touchAsPan && !cal2PtMode)) {
        gestureState = { mode: "pan", startX: spt.x, startY: spt.y, panX0: state.view.panX, panY0: state.view.panY };
        stage.classList.add("tool-panning");
        return;
      }

      // Touch crosshair mode drags canvas instead of accidentally dropping points!
      if (isTouchCrosshairActive() && e.pointerType === "touch") {
        gestureState = { mode: "pan", startX: spt.x, startY: spt.y, panX0: state.view.panX, panY0: state.view.panY };
        stage.classList.add("tool-panning");
        return;
      }

      if (currentTool === "ink") {
        if (state.inkMode === "keyboard") {
          const existingPin = hitTestPin(spt);
          if (existingPin) openInlineNoteEditor({ x: existingPin.x, y: existingPin.y }, existingPin);
          else openInlineNoteEditor(wRaw, null);
          return;
        }
        const pVal = (e.pointerType === "pen" && e.pressure > 0) ? e.pressure : 0.5;
        draftPoints = [{ x: wRaw.x, y: wRaw.y, p: pVal }];
        gestureState = { mode: "ink", pointerId: e.pointerId };
        renderUiSvg();
        return;
      }

      if (currentTool === "lasso" && state.lassoMode === "freehand") {
        // Tapping the green start vertex closes a hybrid / multi-segment lasso immediately
        if (draftPoints.length >= 3) {
          const firstS = worldToScreen(draftPoints[0].x, draftPoints[0].y);
          if (Math.hypot(spt.x - firstS.x, spt.y - firstS.y) < 22) {
            finishPolygon();
            return;
          }
        }
        const pVal = (e.pointerType === "pen" && e.pressure > 0) ? e.pressure : 0.5;
        const startSnap = applySnapAndOrtho(wRaw, null, false, { allowStartSnap: false });
        const startIndex = draftPoints.length;
        draftStrokeMarks.push(startIndex);
        draftPoints.push({ x: startSnap.x, y: startSnap.y, p: pVal, anchor: true });
        gestureState = {
          mode: "lasso_free",
          pointerId: e.pointerId,
          startIndex,
          startedEmpty: startIndex === 0,
          movedPx: 0,
          lastScreen: { x: spt.x, y: spt.y }
        };
        updateLassoBar();
        updateUndoRedoBtns();
        renderUiSvg();
        return;
      }

      if (currentTool === "bucket") {
        const reg = hitTestRegion(wRaw);
        if (reg) {
          pushHistory();
          reg.layerId = state.activeLayerId;
          reg.pattern = state.activePattern;
          const bLay = getLayer(reg.layerId);
          if (bLay && !bLay.visible) bLay.visible = true;
          renderOverlaySvg(); renderUiSvg(); renderColorRow(); markDirty(true);
          showToast("Đã tô " + reg.name + " → " + getLayer(reg.layerId).name);
        } else {
          showToast("Chạm vào bên trong một vùng đã vẽ để tô màu");
        }
        return;
      }

      if (currentTool === "text") {
        const existingPin = hitTestPin(spt);
        if (existingPin) openInlineNoteEditor({ x: existingPin.x, y: existingPin.y }, existingPin);
        else openInlineNoteEditor(wRaw, null);
        return;
      }

      if (currentTool === "edit") {
        // 1) Check selected region vertex drag / midpoint insert
        if (selectedType === "region" && selectedId) {
          const reg = state.regions.find((r) => r.id === selectedId);
          if (reg) {
            for (let i = 0; i < reg.points.length; i++) {
              const vs = worldToScreen(reg.points[i].x, reg.points[i].y);
              if (Math.hypot(spt.x - vs.x, spt.y - vs.y) < 16) {
                pushHistory();
                gestureState = { mode: "dragVertex", regId: reg.id, vIdx: i };
                return;
              }
            }
            for (let i = 0; i < reg.points.length; i++) {
              const a = worldToScreen(reg.points[i].x, reg.points[i].y);
              const b = worldToScreen(reg.points[(i + 1) % reg.points.length].x, reg.points[(i + 1) % reg.points.length].y);
              const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
              if (Math.hypot(b.x - a.x, b.y - a.y) > 36 && Math.hypot(spt.x - mx, spt.y - my) < 13) {
                pushHistory();
                const np = screenToWorld(mx, my);
                reg.points.splice(i + 1, 0, np);
                gestureState = { mode: "dragVertex", regId: reg.id, vIdx: i + 1 };
                renderOverlaySvg(); renderUiSvg(); markDirty(true);
                return;
              }
            }
          }
        }
        // 2) Pin drag / select
        const pin = hitTestPin(spt);
        if (pin) {
          selectedId = pin.id; selectedType = "pin";
          gestureState = { mode: "dragPin", pinId: pin.id, dx: pin.x - wRaw.x, dy: pin.y - wRaw.y };
          updateSelectionBar(); renderUiSvg();
          return;
        }
        // 3) Select region
        const reg = hitTestRegion(wRaw);
        if (reg) {
          selectedId = reg.id; selectedType = "region";
          updateSelectionBar(); renderUiSvg();
        } else {
          selectedId = null; selectedType = null;
          updateSelectionBar(); renderUiSvg();
          gestureState = { mode: "pan", startX: spt.x, startY: spt.y, panX0: state.view.panX, panY0: state.view.panY };
        }
        return;
      }

      // Direct mouse/pen drawing for polygon / rect / measure
      const prev = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
      const forceOrtho = e.shiftKey || (isBarrelPressed(e) && state.spen.barrelAction === "ortho90");
      const pt = applySnapAndOrtho(wRaw, prev, forceOrtho);
      hoverWorld = pt;
      commitPoint(pt);
    });

    stage.addEventListener("pointermove", (e) => {
      const spt = stageLocalCoords(e.clientX, e.clientY);
      if (e.pointerType === "pen") {
        detectedPen = true;
      }
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: spt.x, y: spt.y, type: e.pointerType });
      }

      if (gestureState && gestureState.mode === "pinch" && activePointers.size >= 2) {
        const pts = Array.from(activePointers.values());
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const newZoom = Math.max(0.08, Math.min(8, gestureState.startZoom * (dist / gestureState.startDist)));
        const wx = (gestureState.startMidX - gestureState.startPanX) / gestureState.startZoom;
        const wy = (gestureState.startMidY - gestureState.startPanY) / gestureState.startZoom;
        state.view.zoom = newZoom;
        state.view.panX = midX - wx * newZoom;
        state.view.panY = midY - wy * newZoom;
        if (isTouchCrosshairActive()) updateHoverFromCenter();
        applyViewTransform();
        return;
      }

      if (gestureState && gestureState.mode === "pan") {
        state.view.panX = gestureState.panX0 + (spt.x - gestureState.startX);
        state.view.panY = gestureState.panY0 + (spt.y - gestureState.startY);
        if (isTouchCrosshairActive()) updateHoverFromCenter();
        applyViewTransform();
        return;
      }

      const wRaw = screenToWorld(spt.x, spt.y);
      $("coordLabel").textContent = "X: " + worldLenToM(wRaw.x).toFixed(1) + " m · Y: " + worldLenToM(wRaw.y).toFixed(1) + " m";

      if (gestureState && gestureState.mode === "dragVertex") {
        const reg = state.regions.find((r) => r.id === gestureState.regId);
        if (reg) {
          const snapped = applySnapAndOrtho(wRaw, null, false);
          reg.points[gestureState.vIdx] = { x: snapped.x, y: snapped.y };
          renderOverlaySvg(); renderUiSvg(); updateSelectionBar(); markDirty(true);
        }
        return;
      }

      if (gestureState && gestureState.mode === "dragPin") {
        const pin = state.pins.find((p) => p.id === gestureState.pinId);
        if (pin) {
          pin.x = wRaw.x + gestureState.dx;
          pin.y = wRaw.y + gestureState.dy;
          renderUiSvg(); markDirty(true);
        }
        return;
      }

      if (gestureState && (gestureState.mode === "lasso_free" || gestureState.mode === "ink")) {
        const events = (state.spen.pressureSmooth && e.getCoalescedEvents) ? e.getCoalescedEvents() : [e];
        for (const ev of events) {
          const cs = stageLocalCoords(ev.clientX, ev.clientY);
          if (gestureState.lastScreen) {
            gestureState.movedPx += Math.hypot(cs.x - gestureState.lastScreen.x, cs.y - gestureState.lastScreen.y);
            gestureState.lastScreen = { x: cs.x, y: cs.y };
          }
          const cw = screenToWorld(cs.x, cs.y);
          const pVal = (ev.pointerType === "pen" && ev.pressure > 0) ? ev.pressure : 0.5;
          draftPoints.push({ x: cw.x, y: cw.y, p: pVal });
        }
        renderUiSvg();
        return;
      }

      // Air View hover / mouse rubberband preview
      if ((state.spen.airView || e.pointerType === "mouse") && !isTouchCrosshairActive()) {
        const prev = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
        const forceOrtho = e.shiftKey || (isBarrelPressed(e) && state.spen.barrelAction === "ortho90");
        hoverWorld = applySnapAndOrtho(wRaw, prev, forceOrtho);
        if (draftPoints.length > 0 || currentTool !== "pan") renderUiSvg();
      }
    });

    const endPointer = (e) => {
      const isCancel = (e.type === "pointercancel");
      activePointers.delete(e.pointerId);
      stage.classList.remove("tool-panning");
      if (!gestureState) return;

      if (gestureState.mode === "lasso_free") {
        if (isCancel) {
          draftPoints.length = gestureState.startIndex;
          draftStrokeMarks.pop();
          updateLassoBar();
          updateUndoRedoBtns();
          renderUiSvg();
        } else {
          const rawSeg = draftPoints.slice(gestureState.startIndex);
          if (gestureState.movedPx < 6) {
            if (gestureState.startedEmpty) {
              // Ignore accidental micro-tap on empty canvas
              draftPoints.length = gestureState.startIndex;
              draftStrokeMarks.pop();
            }
            updateLassoBar();
            updateUndoRedoBtns();
            renderUiSvg();
          } else {
            const simplified = simplifyPolyline(rawSeg, 3.5 / state.view.zoom);
            if (simplified.length > 0) {
              simplified[0].anchor = true;
              const lastRaw = simplified[simplified.length - 1];
              const endSnap = applySnapAndOrtho(lastRaw, null, false, { allowStartSnap: true });
              simplified[simplified.length - 1] = { x: endSnap.x, y: endSnap.y, p: lastRaw.p || 0.5, anchor: true };
            }
            draftPoints.length = gestureState.startIndex;
            for (const sp of simplified) draftPoints.push(sp);

            // Auto-close when end returns close to green start vertex; otherwise stay open for hybrid mixing!
            const endPt = draftPoints[draftPoints.length - 1];
            const firstS = draftPoints.length > 0 ? worldToScreen(draftPoints[0].x, draftPoints[0].y) : null;
            const endS = endPt ? worldToScreen(endPt.x, endPt.y) : null;
            const closeDist = (firstS && endS) ? Math.hypot(endS.x - firstS.x, endS.y - firstS.y) : Infinity;

            if (draftPoints.length >= 3 && closeDist < 34) {
              if (closeDist < 12 && draftPoints.length > 3) draftPoints.pop();
              finishPolygon();
            } else {
              updateLassoBar();
              updateUndoRedoBtns();
              renderUiSvg();
              if (gestureState.startedEmpty) {
                showToast("Đã vẽ nét tự do — nối tiếp, đổi Nét thẳng hoặc bấm ✓ Khép & Tô", 3000);
              }
            }
          }
        }
      } else if (gestureState.mode === "ink") {
        const simplified = simplifyPolyline(draftPoints, 1.8 / state.view.zoom);
        draftPoints = [];
        if (simplified.length >= 2) {
          pushHistory();
          const lay = getLayer(state.activeLayerId);
          if (lay && !lay.visible) lay.visible = true;
          state.inks.push({
            id: "ink_" + Date.now(),
            layerId: lay.id,
            color: lay.color,
            width: Math.max(2, 6 / Math.sqrt(Math.max(0.2, state.view.zoom))),
            points: simplified.map((p) => ({
              x: Math.round(p.x * 10) / 10,
              y: Math.round(p.y * 10) / 10,
              p: Math.round((p.p || 0.5) * 100) / 100
            }))
          });
          renderOverlaySvg(); renderUiSvg(); renderColorRow(); markDirty(true);
        }
      }
      if (activePointers.size === 0) gestureState = null;
    };

    stage.addEventListener("pointerup", endPointer);
    stage.addEventListener("pointercancel", endPointer);

    // Wheel zoom on PC
    stage.addEventListener("wheel", (e) => {
      e.preventDefault();
      const spt = stageLocalCoords(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomAt(spt.x, spt.y, factor);
    }, { passive: false });

    // Double-click finishes polygon or deletes vertex in edit mode
    stage.addEventListener("dblclick", (e) => {
      if ((currentTool === "polygon" || (currentTool === "lasso" && state.lassoMode === "straight")) && draftPoints.length >= 3) {
        finishPolygon();
      } else if (currentTool === "edit" && selectedType === "region" && selectedId) {
        const reg = state.regions.find((r) => r.id === selectedId);
        if (reg && reg.points.length > 3) {
          const spt = stageLocalCoords(e.clientX, e.clientY);
          for (let i = 0; i < reg.points.length; i++) {
            const vs = worldToScreen(reg.points[i].x, reg.points[i].y);
            if (Math.hypot(spt.x - vs.x, spt.y - vs.y) < 16) {
              pushHistory();
              reg.points.splice(i, 1);
              renderOverlaySvg(); renderUiSvg(); updateSelectionBar(); markDirty(true);
              showToast("Đã xóa đỉnh");
              return;
            }
          }
        }
      }
    });
  }

  // =========================================================================
  // 7. UI CONTROLS, TOOLBARS & MODALS
  // =========================================================================
  function syncSnapOrthoButtons() {
    ["btnToggleOrtho", "btnPolyOrtho", "btnLassoOrtho"].forEach((id) => {
      const b = $(id);
      if (b) b.classList.toggle("btn-primary", orthoLock);
    });
    ["btnToggleSnap", "btnLassoSnap"].forEach((id) => {
      const b = $(id);
      if (b) b.classList.toggle("btn-primary", snapEnabled);
    });
  }

  function setLassoMode(mode, opts) {
    const o = opts || {};
    const next = (mode === "straight") ? "straight" : "freehand";
    const changed = state.lassoMode !== next;
    state.lassoMode = next;
    updateLassoBar();
    updateCrosshairUi();
    renderUiSvg();
    if (changed && !o.silent) {
      markDirty(true);
      if (draftPoints.length > 0) {
        showToast(next === "straight"
          ? ("Chuyển sang Nét thẳng (giữ " + draftPoints.length + " điểm đang vẽ)")
          : ("Chuyển sang Tự do — kéo để nối tiếp nét cong (" + draftPoints.length + " điểm)"), 2600);
      }
    }
  }

  function updateLassoBar() {
    const bar = $("lassoModeBar");
    if (!bar) return;
    const isLasso = (currentTool === "lasso");
    bar.classList.toggle("is-open", isLasso);
    if (!isLasso) return;

    const isStraight = (state.lassoMode === "straight");
    $("btnLassoFree").classList.toggle("btn-primary", !isStraight);
    $("btnLassoStraight").classList.toggle("btn-primary", isStraight);

    const crosshairOn = isTouchCrosshairActive();
    // Avoid duplicating Snap/90° buttons when #aimActionBar is stacked directly below on mobile touch
    $("btnLassoSnap").style.display = crosshairOn ? "none" : "inline-flex";
    $("btnLassoOrtho").style.display = (!crosshairOn && isStraight) ? "inline-flex" : "none";

    const hasDraft = draftPoints.length > 0;
    const infoEl = $("lassoInfoText");
    infoEl.style.display = hasDraft ? "inline" : "none";
    if (hasDraft) {
      const segs = draftStrokeMarks.length || draftPoints.length;
      infoEl.textContent = draftPoints.length + " điểm" + (segs !== draftPoints.length ? (" · " + segs + " nét") : "");
    }
    $("btnLassoFinish").style.display = (draftPoints.length >= 3) ? "inline-flex" : "none";
    $("btnLassoBack").style.display = hasDraft ? "inline-flex" : "none";
    $("btnLassoCancel").style.display = hasDraft ? "inline-flex" : "none";

    bar.style.bottom = crosshairOn ? "84px" : "36px";
    syncSnapOrthoButtons();
  }

  function setInkMode(mode) {
    state.inkMode = (mode === "keyboard") ? "keyboard" : "pen";
    if (state.inkMode === "pen") closeInlineNoteEditor();
    updateInkBar();
    markDirty(false);
    showToast(state.inkMode === "keyboard"
      ? "⌨️ Nhập bàn phím: chạm lên bản vẽ để gõ ghi chú trực tiếp"
      : "✍️ Bút viết tay: kéo bút S Pen / chuột để viết trực tiếp");
  }

  function updateInkBar() {
    const bar = $("inkModeBar");
    if (!bar) return;
    const isInk = (currentTool === "ink");
    bar.classList.toggle("is-open", isInk);
    if (!isInk) return;
    const isKb = (state.inkMode === "keyboard");
    $("btnInkPen").classList.toggle("btn-primary", !isKb);
    $("btnInkKeyboard").classList.toggle("btn-primary", isKb);
    const sel = $("inkTextSizeSelect");
    if (sel) {
      sel.style.display = isKb ? "inline-block" : "none";
      sel.value = state.inkTextSize || "md";
    }
    const hint = $("inkModeHint");
    if (hint) hint.textContent = isKb ? "Chạm bản vẽ để gõ chữ" : "Kéo để viết tay";
    bar.style.bottom = isTouchCrosshairActive() ? "84px" : "36px";
  }

  // Preset 7 Foundation Handover Inspection & Finishing Layers (v2.0.17)
  const QC_INSPECTION_LAYERS = [
    { id: "qc_rebar", name: "Thép chờ vách, cột (căn chỉnh/cấy)", color: "#ef4444", pattern: "solid", detail: "Kiểm tra vị trí thép chờ vách, cột; nắn chỉnh hoặc lập biện pháp khoan cấy thép cháy nặng" },
    { id: "qc_h1h2", name: "Hố H1, H2 (cắt mí, tạo gờ)", color: "#f97316", pattern: "solid", detail: "Tháo cốp pha, cắt mí tạo gờ các hố H1, H2 và kiểm tra kích thước hình học" },
    { id: "qc_crack", name: "Vết nứt giáp nối / mạch ngừng BT", color: "#a855f7", pattern: "solid", detail: "Mài ráp mạch ngừng bê tông, khoanh vùng & xử lý vết nứt dọc giáp nối các đợt đổ BT" },
    { id: "qc_tierod", name: "Cắt & trám lỗ ty", color: "#06b6d4", pattern: "solid", detail: "Cắt ty xuyên vách, đục mở rộng đầu ty và trám vữa chống thấm không co ngót" },
    { id: "qc_defect", name: "Defect bê tông (đục tẩy, mài, vá)", color: "#eab308", pattern: "solid", detail: "Đục tẩy bê tông chân vách/cột/mặt nền, xử lý rỗ/tổ ong & defect sàn theo trắc đạc" },
    { id: "qc_formwork", name: "Tháo dỡ cốp pha còn lại", color: "#2563eb", pattern: "solid", detail: "Tháo dỡ cốp pha các bể khu 1-3, 2-3, hố thu, hố pit thang máy, thép hộp chân vách hầm" },
    { id: "qc_clean", name: "Dọn vệ sinh mặt bằng bàn giao", color: "#16a34a", pattern: "solid", detail: "Thu dọn vật tư, xà bần, bơm hút nước, vệ sinh sạch mặt bằng bàn giao Phú Xuân" }
  ];

  function loadQcInspectionLayers() {
    if (!Array.isArray(state.layers)) state.layers = [];
    const existingIds = new Set(state.layers.map((l) => l.id));
    let added = 0;
    for (const q of QC_INSPECTION_LAYERS) {
      if (!existingIds.has(q.id)) {
        state.layers.push({
          id: q.id,
          name: q.name,
          color: q.color,
          visible: true,
          opacity: 0.44,
          pattern: q.pattern,
          note: { itemName: q.name, team: "Ncons", elevation: "", status: "Đang làm", progress: 0, detail: q.detail }
        });
        added++;
      }
    }
    if (added > 0) {
      state.activeLayerId = QC_INSPECTION_LAYERS[0].id;
      renderAll();
      if ($("modalLayers") && $("modalLayers").classList.contains("is-open")) renderLayerManager();
      if ($("modalQcGallery") && $("modalQcGallery").classList.contains("is-open")) renderQcGallery();
      markDirty(true);
      showToast("Đã nạp " + added + " lớp Nghiệm thu & Hoàn thiện mặt bằng (bật/tắt riêng từng lớp)!");
    } else {
      showToast("Bộ 7 lớp Nghiệm thu mặt bằng đã có sẵn trong danh sách lớp.");
    }
  }

  function compressImageFileToDataUrl(file, maxDim, quality) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Ảnh không hợp lệ"));
        img.onload = () => {
          const lim = maxDim || 900;
          let w = img.naturalWidth || img.width || lim;
          let h = img.naturalHeight || img.height || lim;
          if (w > lim || h > lim) {
            if (w >= h) { h = Math.round((h * lim) / w); w = lim; }
            else { w = Math.round((w * lim) / h); h = lim; }
          }
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, w);
          cv.height = Math.max(1, h);
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL("image/jpeg", quality || 0.72));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function openPhotoViewer(dataUrl, title, caption) {
    if (!dataUrl) return;
    if ($("photoViewerTitle")) $("photoViewerTitle").textContent = title || "📷 Ảnh hiện trường";
    if ($("photoViewerImg")) $("photoViewerImg").src = dataUrl;
    if ($("photoViewerCaption")) $("photoViewerCaption").textContent = caption || "";
    openModal("modalPhotoViewer");
  }

  function renderInlinePhotoThumbs() {
    const wrap = $("inlineNotePhotoThumbs");
    if (!wrap) return;
    if (!pendingInlinePhotos.length) {
      wrap.innerHTML = "";
      return;
    }
    wrap.innerHTML = pendingInlinePhotos.map((ph, idx) => {
      const phase = ph.phase === "after" ? "after" : "before";
      return '<div class="inline-photo-thumb">' +
        '<img src="' + ph.dataUrl + '" alt="Ảnh lỗi ' + (idx + 1) + '" data-view-ph="' + idx + '">' +
        '<button type="button" class="inline-photo-tag ' + (phase === "after" ? "tag-after" : "tag-before") + '" data-tag-ph="' + idx + '" title="Bấm để đổi nhãn Ảnh Trước / Ảnh Sau xử lý">' + (phase === "after" ? "SAU" : "TRƯỚC") + '</button>' +
        '<button type="button" class="inline-photo-del" data-del-ph="' + idx + '" title="Gỡ ảnh">✕</button>' +
      '</div>';
    }).join("");
    wrap.querySelectorAll("[data-view-ph]").forEach((imgEl) => {
      imgEl.addEventListener("click", () => {
        const ph = pendingInlinePhotos[parseInt(imgEl.dataset.viewPh, 10)];
        if (ph) openPhotoViewer(ph.dataUrl, "📷 Ảnh hiện trường", ($("inlineNoteInput").value || "").trim());
      });
    });
    wrap.querySelectorAll("[data-tag-ph]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const i = parseInt(btn.dataset.tagPh, 10);
        if (!isNaN(i) && pendingInlinePhotos[i]) {
          pendingInlinePhotos[i].phase = pendingInlinePhotos[i].phase === "after" ? "before" : "after";
          renderInlinePhotoThumbs();
        }
      });
    });
    wrap.querySelectorAll("[data-del-ph]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const i = parseInt(btn.dataset.delPh, 10);
        if (!isNaN(i)) {
          pendingInlinePhotos.splice(i, 1);
          renderInlinePhotoThumbs();
        }
      });
    });
  }

  function openInlineNoteEditor(worldPt, existingPin) {
    const ed = $("inlineNoteEditor");
    const stage = $("stage");
    if (!ed || !stage) return;
    pendingInlineNote = {
      worldPt: { x: worldPt.x, y: worldPt.y },
      editPinId: existingPin ? existingPin.id : null
    };
    pendingInlinePhotos = (existingPin && Array.isArray(existingPin.photos))
      ? existingPin.photos.map((p) => ({ ...p }))
      : [];
    const lay = getLayer(existingPin ? existingPin.layerId : state.activeLayerId);
    $("inlineNoteTitle").textContent = (existingPin ? "✏️ Sửa điểm kiểm tra" : "📷 Ghi chú / Điểm lỗi") + (lay ? (" · " + lay.name) : "");
    const sizeVal = (existingPin && existingPin.fontSize) ? existingPin.fontSize : (state.inkTextSize || "md");
    $("inlineNoteSize").value = sizeVal;
    const isQcLay = !!(lay && String(lay.id || "").startsWith("qc_"));
    const stVal = (existingPin && existingPin.status) ? existingPin.status : (isQcLay ? "open" : "info");
    if ($("inlineNoteStatus")) $("inlineNoteStatus").value = stVal;
    const inp = $("inlineNoteInput");
    inp.value = existingPin ? String(existingPin.text || "") : "";
    if ($("inlineNotePhotoInput")) $("inlineNotePhotoInput").value = "";
    renderInlinePhotoThumbs();
    $("btnInlineNoteDel").style.display = existingPin ? "inline-flex" : "none";
    $("btnInlineNoteSave").textContent = existingPin ? "✓ Lưu sửa" : "✓ Lưu điểm";

    const spt = worldToScreen(worldPt.x, worldPt.y);
    const rect = stage.getBoundingClientRect();
    const edW = Math.min(286, Math.max(220, rect.width - 20));
    const edH = 220;
    const left = Math.max(10, Math.min(rect.width - edW - 10, spt.x + 10));
    const top = Math.max(10, Math.min(rect.height - edH - 56, spt.y - 24));
    ed.style.left = left.toFixed(0) + "px";
    ed.style.top = top.toFixed(0) + "px";
    ed.classList.add("is-open");
    setTimeout(() => { try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {} }, 20);
  }

  function closeInlineNoteEditor() {
    const ed = $("inlineNoteEditor");
    if (ed) ed.classList.remove("is-open");
    pendingInlineNote = null;
    pendingInlinePhotos = [];
  }

  function commitInlineNoteEditor() {
    if (!pendingInlineNote) return;
    let txt = ($("inlineNoteInput").value || "").trim();
    const sizeVal = $("inlineNoteSize").value || "md";
    const statusVal = ($("inlineNoteStatus") && $("inlineNoteStatus").value) || "info";
    state.inkTextSize = (sizeVal === "sm" || sizeVal === "lg") ? sizeVal : "md";
    if ($("inkTextSizeSelect")) $("inkTextSizeSelect").value = state.inkTextSize;
    if (!txt && pendingInlinePhotos.length > 0) txt = "Lỗi hiện trường";
    if (pendingInlineNote.editPinId) {
      const pin = state.pins.find((p) => p.id === pendingInlineNote.editPinId);
      if (pin) {
        pushHistory();
        if (!txt && pendingInlinePhotos.length === 0) {
          state.pins = state.pins.filter((p) => p.id !== pin.id);
          if (selectedType === "pin" && selectedId === pin.id) { selectedId = null; selectedType = null; }
          showToast("Đã xóa điểm ghi chú");
        } else {
          pin.text = txt;
          pin.fontSize = state.inkTextSize;
          pin.status = statusVal;
          pin.photos = pendingInlinePhotos.map((p) => ({ ...p }));
          pin.updatedAt = Date.now();
          showToast("Đã cập nhật điểm kiểm tra" + (pin.photos.length ? (" (" + pin.photos.length + " ảnh)") : ""));
        }
        updateSelectionBar(); renderUiSvg(); renderColorRow(); markDirty(true);
        if ($("modalQcGallery") && $("modalQcGallery").classList.contains("is-open")) renderQcGallery();
      }
    } else if (txt || pendingInlinePhotos.length > 0) {
      pushHistory();
      const pLay = getLayer(state.activeLayerId);
      if (pLay && !pLay.visible) pLay.visible = true;
      const autoQcCode = generateNextQcCode(state.activeLayerId);
      state.pins.push({
        id: "pin_" + Date.now(),
        qcCode: autoQcCode,
        layerId: state.activeLayerId,
        x: pendingInlineNote.worldPt.x,
        y: pendingInlineNote.worldPt.y,
        text: txt,
        fontSize: state.inkTextSize,
        status: statusVal,
        photos: pendingInlinePhotos.map((p) => ({ ...p })),
        updatedAt: Date.now()
      });
      renderUiSvg(); renderColorRow(); markDirty(true);
      showToast("Đã lưu điểm trên bản vẽ" + (pendingInlinePhotos.length ? (" kèm " + pendingInlinePhotos.length + " ảnh") : ""));
    }
    closeInlineNoteEditor();
  }

  function jumpToPin(pin) {
    if (!pin) return;
    const lay = getLayer(pin.layerId);
    if (lay && !lay.visible) lay.visible = true;
    state.activeLayerId = pin.layerId;
    selectedType = "pin";
    selectedId = pin.id;
    const stage = $("stage");
    const rect = stage ? stage.getBoundingClientRect() : { width: 800, height: 600 };
    state.view.zoom = Math.max(state.view.zoom || 1, 1.4);
    state.view.panX = rect.width * 0.5 - pin.x * state.view.zoom;
    state.view.panY = rect.height * 0.5 - pin.y * state.view.zoom;
    closeModal("modalQcGallery");
    switchTab("draw");
    applyViewTransform();
    renderAll();
    updateSelectionBar();
    showToast("Đã nhảy tới: " + String(pin.text || "").split(/\r?\n/)[0].slice(0, 40));
  }

  function qcStatusLabel(st) {
    if (st === "open") return "🔴 Cần xử lý";
    if (st === "fixing") return "🟡 Đang khắc phục";
    if (st === "done") return "🟢 Đã đạt NT";
    return "📌 Ghi chú";
  }

  function renderQcGallery() {
    const laySel = $("qcLayerFilter");
    const stSel = $("qcStatusFilter");
    const kpiBox = $("qcKpiStrip");
    const listBox = $("qcGalleryList");
    if (!listBox || !kpiBox) return;
    const curLayVal = (laySel && laySel.value) || "all";
    if (laySel) {
      laySel.innerHTML = '<option value="all">Tất cả lớp công việc (' + state.layers.length + ')</option>' +
        state.layers.map((l) => {
          const cnt = state.pins.filter((p) => p.layerId === l.id).length;
          return '<option value="' + escapeHtml(l.id) + '">' + escapeHtml(l.name) + ' (' + cnt + ')</option>';
        }).join("");
      laySel.value = curLayVal;
    }
    const fLay = (laySel && laySel.value) || "all";
    const fSt = (stSel && stSel.value) || "all";
    const allPins = state.pins || [];
    const openCnt = allPins.filter((p) => p.status === "open").length;
    const fixCnt = allPins.filter((p) => p.status === "fixing").length;
    const doneCnt = allPins.filter((p) => p.status === "done").length;
    const photoTotal = allPins.reduce((acc, p) => acc + (Array.isArray(p.photos) ? p.photos.length : 0), 0);

    kpiBox.innerHTML =
      '<div class="kpi-card"><span class="kpi-label">Tổng điểm</span><span class="kpi-val">' + allPins.length + '</span><span class="kpi-sub">Trên bản vẽ</span></div>' +
      '<div class="kpi-card"><span class="kpi-label">🔴 Cần xử lý</span><span class="kpi-val kpi-bad">' + openCnt + '</span><span class="kpi-sub">Lỗi tồn đọng</span></div>' +
      '<div class="kpi-card"><span class="kpi-label">🟡 Đang sửa</span><span class="kpi-val kpi-warn">' + fixCnt + '</span><span class="kpi-sub">Đang khắc phục</span></div>' +
      '<div class="kpi-card"><span class="kpi-label">🟢 Đã đạt NT</span><span class="kpi-val kpi-good">' + doneCnt + '</span><span class="kpi-sub">Đã nghiệm thu</span></div>' +
      '<div class="kpi-card"><span class="kpi-label">📷 Ảnh chụp</span><span class="kpi-val kpi-ok">' + photoTotal + '</span><span class="kpi-sub">Ảnh hiện trường</span></div>';

    let items = allPins.slice();
    if (fLay !== "all") items = items.filter((p) => p.layerId === fLay);
    if (fSt === "photos") items = items.filter((p) => Array.isArray(p.photos) && p.photos.length > 0);
    else if (fSt !== "all") items = items.filter((p) => (p.status || "info") === fSt);
    items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

    if (!items.length) {
      listBox.innerHTML =
        '<div class="empty-panel-state">' +
          '<strong>Chưa có điểm kiểm tra / lỗi nào khớp bộ lọc</strong>' +
          '<span>Bấm <b>✅ Nạp 7 lớp Nghiệm thu</b>, chọn lớp công việc cần kiểm tra trên thanh đáy, dùng <b>📝 Ghim chữ</b> (hoặc <b>✍️ Viết tay → ⌨️ Bàn phím</b>) chạm trực tiếp lên vị trí lỗi trên bản vẽ để ghi chú &amp; chụp ảnh điện thoại.</span>' +
        '</div>';
      return;
    }

    listBox.innerHTML = items.map((p) => {
      const lay = getLayer(p.layerId);
      const col = lay ? lay.color : "#38bdf8";
      const photos = Array.isArray(p.photos) ? p.photos : [];
      return '<div class="qc-card" style="border-left-color:' + escapeHtml(col) + ';">' +
        '<div class="qc-card-head">' +
          '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
            '<span class="doc-badge" style="border-color:' + escapeHtml(col) + ';color:#f8fafc;">' +
              '<span class="swatch-dot" style="display:inline-block;width:8px;height:8px;margin-right:4px;vertical-align:middle;background:' + escapeHtml(col) + ';"></span>' +
              escapeHtml(lay ? lay.name : "Không rõ lớp") + '</span>' +
            '<select data-qc-st="' + escapeHtml(p.id) + '" style="padding:2px 6px;font-size:11px;">' +
              '<option value="open"' + (p.status === "open" ? " selected" : "") + '>🔴 Cần xử lý</option>' +
              '<option value="fixing"' + (p.status === "fixing" ? " selected" : "") + '>🟡 Đang khắc phục</option>' +
              '<option value="done"' + (p.status === "done" ? " selected" : "") + '>🟢 Đã đạt NT</option>' +
              '<option value="info"' + ((!p.status || p.status === "info") ? " selected" : "") + '>📌 Ghi chú thường</option>' +
            '</select>' +
          '</div>' +
          '<div style="display:flex;gap:5px;">' +
            '<button type="button" data-qc-jump="' + escapeHtml(p.id) + '" style="padding:3px 7px;font-size:11px;">🎯 Tới vị trí</button>' +
            '<button type="button" data-qc-edit="' + escapeHtml(p.id) + '" style="padding:3px 7px;font-size:11px;">📷 Sửa/Ảnh</button>' +
            '<button type="button" class="btn-danger" data-qc-del="' + escapeHtml(p.id) + '" style="padding:3px 7px;font-size:11px;">🗑️</button>' +
          '</div>' +
        '</div>' +
        '<div style="font-size:12.5px;color:#f8fafc;white-space:pre-line;">' + escapeHtml(p.text || "") + '</div>' +
        (photos.length ? '<div class="qc-thumbs">' + photos.map((ph, idx) => '<img src="' + ph.dataUrl + '" alt="Ảnh ' + (idx + 1) + '" data-qc-zoom="' + escapeHtml(p.id) + ':' + idx + '">').join("") + '</div>' : "") +
      '</div>';
    }).join("");

    listBox.querySelectorAll("[data-qc-st]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const pin = state.pins.find((x) => x.id === sel.dataset.qcSt);
        if (!pin) return;
        pushHistory();
        pin.status = sel.value;
        pin.updatedAt = Date.now();
        renderUiSvg(); markDirty(true); renderQcGallery();
      });
    });
    listBox.querySelectorAll("[data-qc-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pin = state.pins.find((x) => x.id === btn.dataset.qcJump);
        if (pin) jumpToPin(pin);
      });
    });
    listBox.querySelectorAll("[data-qc-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pin = state.pins.find((x) => x.id === btn.dataset.qcEdit);
        if (!pin) return;
        jumpToPin(pin);
        setTimeout(() => openInlineNoteEditor({ x: pin.x, y: pin.y }, pin), 60);
      });
    });
    listBox.querySelectorAll("[data-qc-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!window.confirm("Xóa điểm kiểm tra này?")) return;
        pushHistory();
        state.pins = state.pins.filter((x) => x.id !== btn.dataset.qcDel);
        renderUiSvg(); renderColorRow(); markDirty(true); renderQcGallery();
      });
    });
    listBox.querySelectorAll("[data-qc-zoom]").forEach((imgEl) => {
      imgEl.addEventListener("click", () => {
        const [pid, idxStr] = String(imgEl.dataset.qcZoom || "").split(":");
        const pin = state.pins.find((x) => x.id === pid);
        const ph = pin && Array.isArray(pin.photos) ? pin.photos[parseInt(idxStr, 10)] : null;
        if (ph) {
          const lay = getLayer(pin.layerId);
          openPhotoViewer(ph.dataUrl, "📷 " + (lay ? lay.name : "Ảnh hiện trường"), pin.text);
        }
      });
    });
  }

  function buildQcZaloReport() {
    const pins = state.pins || [];
    const openCnt = pins.filter((p) => p.status === "open").length;
    const fixCnt = pins.filter((p) => p.status === "fixing").length;
    const doneCnt = pins.filter((p) => p.status === "done").length;
    const photoCnt = pins.reduce((s, p) => s + (Array.isArray(p.photos) ? p.photos.length : 0), 0);
    const lines = [
      "📷 BÁO CÁO KIỂM TRA NGHIỆM THU MẶT BẰNG — " + formatViDate(todayIsoDate()),
      state.pdfName ? ("📄 Bản vẽ: " + state.pdfName) : "📄 Mặt bằng kết cấu móng Horizon",
      "📊 Tổng: " + pins.length + " điểm (🔴 " + openCnt + " cần xử lý | 🟡 " + fixCnt + " đang sửa | 🟢 " + doneCnt + " đạt NT | 📷 " + photoCnt + " ảnh)",
      "--------------------------------"
    ];
    for (const l of state.layers) {
      const lp = pins.filter((p) => p.layerId === l.id);
      if (!lp.length) continue;
      lines.push("▪ " + l.name.toUpperCase() + " (" + lp.length + " điểm):");
      for (const p of lp) {
        const pc = Array.isArray(p.photos) ? p.photos.length : 0;
        lines.push("  • " + qcStatusLabel(p.status) + ": " + String(p.text || "").replace(/\r?\n/g, " / ") + (pc ? (" [📷 " + pc + " ảnh]") : ""));
      }
    }
    return lines.join("\n");
  }

  function setTool(tool) {
    currentTool = tool;
    clearDraft();
    closeInlineNoteEditor();
    if (tool !== "edit") { selectedId = null; selectedType = null; }
    document.querySelectorAll(".tool-btn").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.tool === tool);
    });
    const stage = $("stage");
    stage.classList.remove("tool-draw", "tool-bucket", "tool-edit");
    if (["polygon", "rect", "lasso", "ink", "measure", "text"].includes(tool)) stage.classList.add("tool-draw");
    if (tool === "bucket") stage.classList.add("tool-bucket");
    if (tool === "edit") stage.classList.add("tool-edit");
    updateSelectionBar();
    updatePolyBar();
    updateLassoBar();
    updateInkBar();
    updateCrosshairUi();
    updateUndoRedoBtns();
    renderUiSvg();
  }

  function updatePolyBar() {
    const bar = $("polyActionBar");
    const show = draftPoints.length > 0 && ["polygon", "rect", "measure"].includes(currentTool);
    bar.classList.toggle("is-open", show);
    if (show) {
      $("polyInfoText").textContent = currentTool === "rect"
        ? "Chờ góc 2"
        : (draftPoints.length + " điểm");
      $("btnPolyFinish").style.display = currentTool === "polygon" ? "inline-flex" : "none";
    }
    if (isTouchCrosshairActive()) {
      $("aimActionBar").classList.toggle("is-open", true);
      bar.style.bottom = "84px";
    } else {
      bar.style.bottom = "36px";
    }
    syncSnapOrthoButtons();
  }

  function updateSelectionBar() {
    const bar = $("selectionBar");
    if (!selectedId) { bar.classList.remove("is-open"); return; }
    const selLay = $("selLayerQuick");
    const selPat = $("selPatternQuick");
    const btnDup = $("btnSelDup");
    const btnRen = $("btnSelRename");
    if (selectedType === "region") {
      const reg = state.regions.find((r) => r.id === selectedId);
      if (!reg) { bar.classList.remove("is-open"); return; }
      const area = worldAreaToM2(polyAreaWorld(reg.points));
      const perim = worldLenToM(polyPerimeterWorld(reg.points));
      $("selName").textContent = reg.name;
      $("selMetrics").textContent = area.toFixed(1) + " m² · " + perim.toFixed(1) + " m";
      selLay.innerHTML = state.layers.map((l) =>
        '<option value="' + escapeHtml(l.id) + '"' + (l.id === reg.layerId ? " selected" : "") + '>' + escapeHtml(l.name) + '</option>'
      ).join("");
      selPat.style.display = "";
      btnDup.style.display = "";
      btnRen.textContent = "Đổi tên";
      selPat.value = reg.pattern || "solid";
      bar.classList.add("is-open");
    } else {
      const pin = state.pins.find((p) => p.id === selectedId);
      if (!pin) { bar.classList.remove("is-open"); return; }
      $("selName").textContent = "Ghim chữ";
      $("selMetrics").textContent = pin.text.slice(0, 20);
      selLay.innerHTML = state.layers.map((l) =>
        '<option value="' + escapeHtml(l.id) + '"' + (l.id === pin.layerId ? " selected" : "") + '>' + escapeHtml(l.name) + '</option>'
      ).join("");
      selPat.style.display = "none";
      btnDup.style.display = "none";
      btnRen.textContent = "Sửa chữ";
      bar.classList.add("is-open");
    }
  }

  function showAllLayers() {
    state.layers.forEach((l) => { l.visible = true; });
    if ($("modalLayers") && $("modalLayers").classList.contains("is-open")) {
      renderLayerManager();
    }
    renderAll();
    markDirty(true);
    showToast("Đã bật hiện tất cả " + state.layers.length + " lớp màu");
  }

  let splitLayerScope = "draw"; // 'draw' | 'qc' when in Split tab

  function isQcLayer(layer) {
    return !!(layer && String(layer.id || "").startsWith("qc_"));
  }

  function updateToolRowForTab() {
    const toolRow = $("toolRow");
    if (!toolRow) return;
    const isQc = currentTab === "qc";
    const qcAllowedTools = new Set(["pan", "lasso", "ink", "edit", "text", "measure"]);
    toolRow.querySelectorAll("[data-tool]").forEach((btn) => {
      const t = btn.dataset.tool;
      btn.style.display = (isQc && !qcAllowedTools.has(t)) ? "none" : "";
      if (t === "text") {
        const lbl = btn.querySelector("span:last-child");
        if (lbl) lbl.textContent = isQc ? "Ghim lỗi" : "Ghim chữ";
      }
      if (t === "lasso") {
        const lbl = btn.querySelector("span:last-child");
        if (lbl) lbl.textContent = isQc ? "Khoanh lỗi" : "Khoanh";
      }
    });
    if (isQc && !qcAllowedTools.has(currentTool)) {
      setTool("pan");
    }
  }

  function renderColorRow() {
    const row = $("colorRow");
    if (!row) return;
    const counts = {};
    for (const r of state.regions) counts[r.layerId] = (counts[r.layerId] || 0) + 1;
    for (const p of state.pins) counts[p.layerId] = (counts[p.layerId] || 0) + 1;

    // Context-aware layer filtering by active top tab (v2.0.27)
    const showQcOnly = (currentTab === "qc") || (currentTab === "split" && splitLayerScope === "qc");
    const visibleList = state.layers.filter((l) => showQcOnly ? isQcLayer(l) : !isQcLayer(l));
    const hiddenCount = visibleList.filter((l) => !l.visible).length;

    let html = "";
    if (currentTab === "split") {
      html += '<button type="button" id="btnSplitScopeToggle" class="color-pill" style="border-color:#38bdf8;color:#38bdf8;" title="Chuyển nhanh giữa lớp Mặt bằng và lớp Nghiệm thu">' +
        (splitLayerScope === "qc" ? "🎨 Lớp Mặt bằng" : "📷 Lớp Nghiệm thu") +
      '</button>';
    }
    if (hiddenCount > 0) {
      html += '<button type="button" id="btnShowAllQuick" class="color-pill is-show-all" title="Bật lại tất cả lớp đang ẩn trong nhóm này">👁️ Hiện hết (' + hiddenCount + ')</button>';
    }
    for (const l of visibleList) {
      const cnt = counts[l.id] || 0;
      const cls = "color-pill" +
        (l.id === state.activeLayerId ? " is-active" : "") +
        (!l.visible ? " is-hidden-layer" : "");
      html += '<button type="button" class="' + cls + '" data-layer-id="' + escapeHtml(l.id) + '" title="' + (!l.visible ? "Đang ẩn — bấm để bật lại & chọn" : "Bấm chọn lớp, chạm đúp mở ghi chú") + '">' +
        '<span class="swatch-dot" style="background:' + escapeHtml(l.color) + ';"></span>' +
        '<span>' + (!l.visible ? "🙈 " : "") + escapeHtml(l.name) + (cnt ? " (" + cnt + ")" : "") + '</span>' +
      '</button>';
    }
    if (showQcOnly) {
      html += '<button type="button" id="btnQcOpenGalleryQuick" class="color-pill" style="border-color:#38bdf8;color:#38bdf8;">📋 Biên bản &amp; PDF</button>';
      html += '<button type="button" id="btnAddQcLayerQuick" class="color-pill">+ Lớp NT</button>';
    } else {
      html += '<button type="button" id="btnAddLayerQuick" class="color-pill">+ Lớp</button>';
      html += '<button type="button" id="btnOpenLayersMgr" class="color-pill">🎛️ Lớp &amp; Mẫu</button>';
    }
    row.innerHTML = html;

    const btnScope = $("btnSplitScopeToggle");
    if (btnScope) btnScope.addEventListener("click", () => {
      splitLayerScope = (splitLayerScope === "qc") ? "draw" : "qc";
      renderColorRow();
    });
    const btnAll = $("btnShowAllQuick");
    if (btnAll) btnAll.addEventListener("click", showAllLayers);

    row.querySelectorAll("[data-layer-id]").forEach((btn) => {
      let lastTap = 0;
      btn.addEventListener("click", () => {
        const lid = btn.dataset.layerId;
        const lay = getLayer(lid);
        const now = Date.now();
        if (now - lastTap < 330 && lid === state.activeLayerId) {
          openNotesModal(lid);
        } else {
          state.activeLayerId = lid;
          if (lay && !lay.visible) {
            lay.visible = true;
            showToast("Đã bật hiện lớp: " + lay.name);
          }
          renderAll();
          markDirty(true);
        }
        lastTap = now;
      });
    });
    if ($("btnAddLayerQuick")) $("btnAddLayerQuick").addEventListener("click", addNewLayer);
    if ($("btnOpenLayersMgr")) $("btnOpenLayersMgr").addEventListener("click", () => { renderLayerManager(); openModal("modalLayers"); });
    if ($("btnQcOpenGalleryQuick")) $("btnQcOpenGalleryQuick").addEventListener("click", () => { renderQcGallery(); openModal("modalQcGallery"); });
    if ($("btnAddQcLayerQuick")) $("btnAddQcLayerQuick").addEventListener("click", () => {
      const name = window.prompt("Tên lớp Nghiệm thu mới:", "Hạng mục NT " + (state.layers.filter(isQcLayer).length + 1));
      if (!name || !name.trim()) return;
      pushHistory();
      const color = EXTRA_COLORS[state.layers.length % EXTRA_COLORS.length];
      const lay = {
        id: "qc_custom_" + Date.now(),
        name: name.trim(),
        color,
        visible: true,
        opacity: 0.42,
        pattern: state.activePattern,
        note: { itemName: name.trim(), team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
      };
      state.layers.push(lay);
      state.activeLayerId = lay.id;
      renderAll();
      markDirty(true);
    });
  }

  function addNewLayer() {
    const name = window.prompt("Tên lớp màu mới:", "Khu " + (state.layers.length + 1));
    if (!name || !name.trim()) return;
    pushHistory();
    const color = EXTRA_COLORS[state.layers.length % EXTRA_COLORS.length];
    const lay = {
      id: "lay_" + Date.now(),
      name: name.trim(),
      color,
      visible: true,
      opacity: 0.42,
      pattern: state.activePattern,
      note: { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }
    };
    state.layers.push(lay);
    state.activeLayerId = lay.id;
    renderAll();
    markDirty(true);
  }

  function renderLayerManager() {
    $("chkAutoFill").checked = state.autoFill;
    $("selBlendMode").value = state.blendMode;
    document.querySelectorAll("#defaultPatternGrid [data-pat]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.pat === state.activePattern);
    });
    const list = $("layerMgrList");
    list.innerHTML = state.layers.map((l) =>
      '<div class="layer-mgr-item">' +
        '<div class="layer-mgr-top">' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<input type="color" data-lcolor="' + escapeHtml(l.id) + '" value="' + escapeHtml(l.color) + '" style="width:28px;height:26px;padding:1px;border-radius:6px;">' +
            '<input type="text" data-lname="' + escapeHtml(l.id) + '" value="' + escapeHtml(l.name) + '" style="width:110px;padding:4px 6px;">' +
          '</div>' +
          '<div style="display:flex;gap:4px;">' +
            '<button type="button" data-lvis="' + escapeHtml(l.id) + '">' + (l.visible ? "👁️" : "🙈") + '</button>' +
            '<button type="button" class="' + (l.visible && state.layers.filter((x) => x.visible).length === 1 ? "btn-primary" : "") + '" data-lsolo="' + escapeHtml(l.id) + '">Solo</button>' +
            '<button type="button" data-lnote="' + escapeHtml(l.id) + '">📝</button>' +
            (state.layers.length > 1 ? '<button type="button" class="btn-danger" data-ldel="' + escapeHtml(l.id) + '">✕</button>' : '') +
          '</div>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;font-size:11px;">' +
          '<span>Độ mờ:</span>' +
          '<input type="range" min="10" max="90" value="' + Math.round(l.opacity * 100) + '" data-lopac="' + escapeHtml(l.id) + '" style="flex:1;padding:0;">' +
          '<span>' + Math.round(l.opacity * 100) + '%</span>' +
        '</div>' +
      '</div>'
    ).join("");

    list.querySelectorAll("[data-lcolor]").forEach((el) => {
      el.addEventListener("input", () => {
        const l = getLayer(el.dataset.lcolor);
        if (l) { l.color = el.value; renderOverlaySvg(); renderColorRow(); renderLegend(); markDirty(true); }
      });
    });
    list.querySelectorAll("[data-lname]").forEach((el) => {
      el.addEventListener("change", () => {
        const l = getLayer(el.dataset.lname);
        if (l) { l.name = el.value.trim() || l.name; renderColorRow(); renderLegend(); markDirty(true); }
      });
    });
    list.querySelectorAll("[data-lopac]").forEach((el) => {
      el.addEventListener("input", () => {
        const l = getLayer(el.dataset.lopac);
        if (l) {
          l.opacity = parseInt(el.value, 10) / 100;
          el.nextElementSibling.textContent = el.value + "%";
          renderOverlaySvg(); markDirty(true);
        }
      });
    });
    list.querySelectorAll("[data-lvis]").forEach((el) => {
      el.addEventListener("click", () => {
        const l = getLayer(el.dataset.lvis);
        if (l) { l.visible = !l.visible; renderLayerManager(); renderAll(); markDirty(true); }
      });
    });
    list.querySelectorAll("[data-lsolo]").forEach((el) => {
      el.addEventListener("click", () => {
        const target = el.dataset.lsolo;
        const alreadySolo = state.layers.every((l) => l.visible === (l.id === target));
        if (alreadySolo) {
          showAllLayers();
        } else {
          state.layers.forEach((l) => { l.visible = (l.id === target); });
          state.activeLayerId = target;
          renderLayerManager(); renderAll(); markDirty(true);
          showToast("Chỉ hiện riêng lớp " + getLayer(target).name + " — bấm Solo lần nữa hoặc Hiện tất cả để mở lại");
        }
      });
    });
    list.querySelectorAll("[data-lnote]").forEach((el) => {
      el.addEventListener("click", () => { closeModal("modalLayers"); openNotesModal(el.dataset.lnote); });
    });
    list.querySelectorAll("[data-ldel]").forEach((el) => {
      el.addEventListener("click", () => {
        if (!window.confirm("Xóa lớp màu này cùng các vùng thuộc lớp?")) return;
        pushHistory();
        const lid = el.dataset.ldel;
        state.layers = state.layers.filter((l) => l.id !== lid);
        state.regions = state.regions.filter((r) => r.layerId !== lid);
        state.inks = state.inks.filter((k) => k.layerId !== lid);
        state.pins = state.pins.filter((p) => p.layerId !== lid);
        if (state.activeLayerId === lid) state.activeLayerId = state.layers[0].id;
        renderLayerManager(); renderAll(); markDirty(true);
      });
    });
  }

  function layerStats(layerId) {
    const regs = state.regions.filter((r) => r.layerId === layerId);
    const totalM2 = regs.reduce((sum, r) => sum + worldAreaToM2(polyAreaWorld(r.points)), 0);
    return { count: regs.length, totalM2 };
  }

  function renderLegend() {
    const box = $("legendContent");
    if (!box) return;
    box.innerHTML = state.layers.map((l) => {
      const st = layerStats(l.id);
      const n = l.note || {};
      return '<div class="legend-item">' +
        '<span class="legend-swatch" style="background:' + escapeHtml(l.color) + ';"></span>' +
        '<div>' +
          '<strong>' + escapeHtml(l.name) + '</strong> (' + st.count + ' vùng · ' + st.totalM2.toFixed(1) + ' m²)<br>' +
          '<span style="color:#94a3b8;">' + escapeHtml(n.itemName || "Chưa đặt hạng mục") +
          (n.team ? " · " + escapeHtml(n.team) : "") +
          (n.elevation ? " · CĐ: " + escapeHtml(n.elevation) : "") + '</span>' +
        '</div>' +
      '</div>';
    }).join("");
    $("legendFloat").classList.toggle("is-open", state.showLegend);
    $("btnLegendToggle").classList.toggle("is-active", state.showLegend);
  }

  function openNotesModal(focusLayerId) {
    const body = $("notesListBody");
    body.innerHTML = state.layers.map((l) => {
      const st = layerStats(l.id);
      const n = l.note || (l.note = { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" });
      return '<div class="note-card" id="noteCard_' + escapeHtml(l.id) + '" style="border-left-color:' + escapeHtml(l.color) + ';">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<strong>' + escapeHtml(l.name) + '</strong>' +
          '<span style="font-size:11px;color:#38bdf8;">' + st.count + ' vùng · ' + st.totalM2.toFixed(2) + ' m²</span>' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<input type="text" placeholder="Tên hạng mục" data-nf="itemName" data-lid="' + escapeHtml(l.id) + '" value="' + escapeHtml(n.itemName) + '">' +
          '<input type="text" placeholder="Tổ đội / Phụ trách" data-nf="team" data-lid="' + escapeHtml(l.id) + '" value="' + escapeHtml(n.team) + '">' +
        '</div>' +
        '<div class="form-grid-2">' +
          '<input type="text" placeholder="Cao độ (VD: +4.4 → -0.6m)" data-nf="elevation" data-lid="' + escapeHtml(l.id) + '" value="' + escapeHtml(n.elevation) + '">' +
          '<select data-nf="status" data-lid="' + escapeHtml(l.id) + '">' +
            ["Chưa làm", "Đang làm", "Chờ nghiệm thu", "Hoàn thành"].map((s) =>
              '<option value="' + s + '"' + (n.status === s ? " selected" : "") + '>' + s + '</option>'
            ).join("") +
          '</select>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;font-size:11px;">' +
          '<span>Tiến độ:</span>' +
          '<input type="range" min="0" max="100" step="5" data-nf="progress" data-lid="' + escapeHtml(l.id) + '" value="' + (n.progress || 0) + '" style="flex:1;padding:0;">' +
          '<span>' + (n.progress || 0) + '%</span>' +
        '</div>' +
        '<textarea rows="2" placeholder="Ghi chú chi tiết thi công..." data-nf="detail" data-lid="' + escapeHtml(l.id) + '">' + escapeHtml(n.detail) + '</textarea>' +
      '</div>';
    }).join("");

    body.querySelectorAll("[data-nf]").forEach((el) => {
      const ev = (el.tagName === "SELECT" || el.type === "range") ? "input" : "change";
      el.addEventListener(ev, () => {
        const l = getLayer(el.dataset.lid);
        if (!l) return;
        const f = el.dataset.nf;
        l.note[f] = f === "progress" ? parseInt(el.value, 10) : el.value;
        if (f === "progress") el.nextElementSibling.textContent = el.value + "%";
        renderLegend();
        markDirty(true);
      });
    });

    openModal("modalNotes");
    if (focusLayerId) {
      setTimeout(() => {
        const card = $("noteCard_" + focusLayerId);
        if (card && card.scrollIntoView) card.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
    }
  }

  function buildZaloSummary() {
    const lines = ["📋 BÁO CÁO PHÂN KHU BẢN VẼ HORIZON"];
    if (state.pdfName) lines.push("📄 File: " + state.pdfName);
    lines.push("📏 Tỉ lệ: 1pt = " + state.mmPerWorldPx.toFixed(2) + " mm");
    lines.push("--------------------------------");
    for (const l of state.layers) {
      const st = layerStats(l.id);
      const n = l.note || {};
      if (st.count === 0 && !n.itemName && !n.detail) continue;
      lines.push("● " + l.name.toUpperCase() + " — " + st.totalM2.toFixed(2) + " m² (" + st.count + " vùng)");
      if (n.itemName) lines.push("  • Hạng mục: " + n.itemName);
      if (n.team) lines.push("  • Tổ đội: " + n.team);
      if (n.elevation) lines.push("  • Cao độ: " + n.elevation);
      lines.push("  • Tiến độ: " + (n.status || "Chưa làm") + " (" + (n.progress || 0) + "%)");
      if (n.detail) lines.push("  • Ghi chú: " + n.detail);
    }
    return lines.join("\n");
  }

  // =========================================================================
  // 8. SAVE / CHECKPOINTS / JSON / HZN1 BASE64 CODEC
  // =========================================================================
  function getCheckpoints() {
    try {
      const raw = safeLsGet(LS_CKPT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
  }

  function isCheckpointForCurrentPdf(ck) {
    if (!ck) return false;
    if (ck.pdfKey) return ck.pdfKey === state.pdfKey;
    // Legacy v2.0.0–v2.0.4 checkpoints without pdfKey: match by pdfName
    const ckName = (ck.payload && ck.payload.pdfName) || ck.pdfName || "";
    return ckName === (state.pdfName || "");
  }

  function renderCheckpoints() {
    const list = $("ckptList");
    const allCkpts = getCheckpoints();
    const visible = [];
    allCkpts.forEach((c, rawIdx) => {
      if (isCheckpointForCurrentPdf(c)) visible.push({ c, rawIdx });
    });
    if (visible.length === 0) {
      const otherCount = allCkpts.length;
      list.innerHTML = '<small style="color:#94a3b8;">Chưa có mốc lưu nào cho bản vẽ này' +
        (otherCount > 0 ? (' (đang có ' + otherCount + ' mốc thuộc bản PDF khác)') : '') + '.</small>';
      return;
    }
    list.innerHTML = visible.map(({ c, rawIdx }) =>
      '<div class="ckpt-item">' +
        '<div><strong>' + escapeHtml(c.name) + '</strong><br>' +
          '<small style="color:#94a3b8;">' + escapeHtml(c.time) + ' · ' + c.regionCount + ' vùng</small></div>' +
        '<div style="display:flex;gap:5px;">' +
          '<button type="button" class="btn-primary" data-ck-load="' + rawIdx + '">Mở</button>' +
          '<button type="button" class="btn-danger" data-ck-del="' + rawIdx + '">✕</button>' +
        '</div>' +
      '</div>'
    ).join("");
    list.querySelectorAll("[data-ck-load]").forEach((b) => {
      b.addEventListener("click", () => {
        try {
          const ck = getCheckpoints()[parseInt(b.dataset.ckLoad, 10)];
          if (!ck || !ck.payload) {
            showToast("Mốc lưu bị trống hoặc đã hỏng", 3500);
            return;
          }
          pushHistory();
          importProjectObject(ck.payload, { preserveCurrentPdfIdentity: true });
          closeModal("modalSave");
          showToast("Đã mở mốc: " + ck.name + " (" + state.regions.length + " vùng)");
        } catch (err) {
          try { console.error("Checkpoint load error:", err); } catch (_) {}
          showToast("Lỗi mở mốc: " + (err && err.message ? err.message : "không xác định"), 5000);
        }
      });
    });
    list.querySelectorAll("[data-ck-del]").forEach((b) => {
      b.addEventListener("click", () => {
        const arr = getCheckpoints();
        arr.splice(parseInt(b.dataset.ckDel, 10), 1);
        safeLsSet(LS_CKPT_KEY, JSON.stringify(arr));
        renderCheckpoints();
      });
    });
  }

  async function switchToSavedPdf(pdfKey) {
    if (!pdfKey) return;
    if (pdfKey === state.pdfKey) {
      closeModal("modalSave");
      showToast("Bạn đang mở sẵn bản vẽ này");
      return;
    }
    const map = getSavedDocsMap();
    const entry = map[pdfKey];
    if (!entry) {
      showToast("Không tìm thấy dữ liệu bản vẽ đã lưu", 3500);
      return;
    }

    // Save current workspace first
    clearTimeout(saveTimer);
    persistState(false);

    if (pdfKey === SCRATCH_PDF_KEY) {
      pdfDoc = null;
      pdfPage = null;
      pdfArrayBuffer = null;
      pdfTextCache = [];
      historyStack = [];
      redoStack = [];
      importProjectObject(entry.state, { skipPdfMismatchConfirm: true });
      $("pdfNameChip").textContent = "Lưới CAD mẫu";
      $("pdfNameChip").title = "Chưa nạp PDF";
      $("btnPdfText").textContent = "Nạp PDF";
      closeModal("modalSave");
      showToast("Đã chuyển sang Lưới CAD mẫu (" + state.regions.length + " vùng)");
      return;
    }

    try {
      let stored = await loadPdfBlob(pdfKey);
      if ((!stored || !stored.data) && isCloudReady() && entry.cloudPdfPath) {
        showToast("☁️ Đang tải file PDF gốc từ Supabase Cloud...", 5000);
        const dlBuf = await downloadPdfFromSupabase(entry.cloudPdfPath);
        if (dlBuf && dlBuf.byteLength > 0) {
          await savePdfBlob(dlBuf, entry.pdfName || "cloud.pdf", pdfKey);
          stored = { pdfKey, data: dlBuf, name: entry.pdfName || "cloud.pdf" };
        }
      }
      if (stored && stored.data) {
        await loadPdfBufferInternal(stored.data, stored.name || entry.pdfName);
        closeModal("modalSave");
      } else {
        pdfDoc = null;
        pdfPage = null;
        pdfArrayBuffer = null;
        pdfTextCache = [];
        historyStack = [];
        redoStack = [];
        importProjectObject(entry.state, { skipPdfMismatchConfirm: true });
        $("pdfNameChip").textContent = (entry.pdfName || "Bản PDF") + " (chọn lại PDF)";
        $("btnPdfText").textContent = "Nạp PDF";
        closeModal("modalSave");
        showToast("Đã mở lớp màu của " + entry.pdfName + " — bấm Nạp PDF để chọn lại file PDF gốc", 4500);
      }
    } catch (err) {
      showToast("Lỗi chuyển bản vẽ: " + (err && err.message ? err.message : "không xác định"), 4500);
    }
  }

  async function deleteSavedPdf(pdfKey) {
    const map = getSavedDocsMap();
    const entry = map[pdfKey];
    if (!entry) return;
    if (!window.confirm("Xóa bản lưu của '" + entry.pdfName + "' (gồm " + entry.regionCount + " vùng màu và mốc lưu riêng)?")) return;
    delete map[pdfKey];
    safeLsSet(LS_DOCS_KEY, JSON.stringify(map));

    // Remove checkpoints belonging to this PDF
    const ckpts = getCheckpoints().filter((c) => c.pdfKey !== pdfKey);
    safeLsSet(LS_CKPT_KEY, JSON.stringify(ckpts));
    if (pdfKey !== SCRATCH_PDF_KEY) {
      await deletePdfBlob(pdfKey);
    }
    if (isCloudReady()) {
      cloudDeleteRemoteDoc(pdfKey, entry.cloudPdfPath).catch(() => {});
    }

    if (state.pdfKey === pdfKey) {
      state = createFreshPdfState(state.pdfKey, state.pdfName);
      historyStack = [];
      redoStack = [];
      selectedId = null;
      selectedType = null;
      clearDraft();
      if (!pdfPage) drawFallbackCadGrid();
      renderAll();
      safeLsSet(LS_STATE_KEY, JSON.stringify(state));
    }
    renderSavedDocs();
    renderCheckpoints();
    showToast("Đã xóa dữ liệu bản vẽ: " + entry.pdfName);
  }

  function renderSavedDocs() {
    const list = $("savedDocsList");
    if (!list) return;
    const map = getSavedDocsMap();
    const entries = Object.values(map).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (entries.length === 0) {
      list.innerHTML = '<small style="color:#94a3b8;">Chưa có bản PDF nào được lưu riêng. Khi bạn nạp PDF và vẽ, hệ thống tự tách lưu theo từng file.</small>';
      return;
    }
    list.innerHTML = entries.map((d) => {
      const isCur = d.pdfKey === state.pdfKey;
      const dt = d.updatedAt ? new Date(d.updatedAt).toLocaleString("vi-VN") : "";
      return '<div class="ckpt-item' + (isCur ? " is-active-doc" : "") + '">' +
        '<div style="min-width:0;flex:1;">' +
          '<strong style="word-break:break-word;">' + escapeHtml(d.pdfName || "Bản PDF") + '</strong>' +
          (isCur ? '<span class="doc-badge">Đang mở</span>' : '') +
          ((d.cloudSyncedAt || d.cloudPdfPath) ? '<span class="doc-badge is-cloud" title="Đã đồng bộ Supabase Cloud">☁️</span>' : '') + '<br>' +
          '<small style="color:#94a3b8;">' + (d.regionCount || 0) + ' vùng · ' + (d.inkCount || 0) + ' nét' + (dt ? (' · ' + escapeHtml(dt)) : '') + '</small>' +
        '</div>' +
        '<div style="display:flex;gap:5px;flex-shrink:0;">' +
          (!isCur ? '<button type="button" class="btn-primary" data-doc-open="' + escapeHtml(d.pdfKey) + '">Mở</button>' : '') +
          '<button type="button" class="btn-danger" data-doc-del="' + escapeHtml(d.pdfKey) + '" title="Xóa bản lưu này">✕</button>' +
        '</div>' +
      '</div>';
    }).join("");

    list.querySelectorAll("[data-doc-open]").forEach((b) => {
      b.addEventListener("click", () => switchToSavedPdf(b.dataset.docOpen));
    });
    list.querySelectorAll("[data-doc-del]").forEach((b) => {
      b.addEventListener("click", () => deleteSavedPdf(b.dataset.docDel));
    });
  }

  function encodeBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    const chunks = [];
    const CHUNK = 8192;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK)));
    }
    return "HZN1:" + btoa(chunks.join(""));
  }

  function decodeBase64Utf8(code) {
    const clean = String(code || "").trim();
    if (!clean.startsWith("HZN1:")) throw new Error("Mã phải bắt đầu bằng HZN1:");
    const bin = atob(clean.slice(5));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function normalizeProjectState(obj) {
    if (!obj || typeof obj !== "object" || !Array.isArray(obj.layers) || obj.layers.length === 0) {
      throw new Error("Dữ liệu dự án không hợp lệ");
    }
    const base = createInitialState();
    const out = Object.assign(base, obj);
    out.pdfKey = (obj.pdfKey && typeof obj.pdfKey === "string") ? obj.pdfKey : SCRATCH_PDF_KEY;
    out.layers = obj.layers.map((l, idx) => ({
      id: (l && l.id) ? String(l.id) : ("lay_" + idx),
      name: (l && l.name) ? String(l.name) : ("Lớp " + (idx + 1)),
      color: (l && l.color) ? String(l.color) : EXTRA_COLORS[idx % EXTRA_COLORS.length],
      visible: l && l.visible !== undefined ? !!l.visible : true,
      opacity: (l && typeof l.opacity === "number" && isFinite(l.opacity)) ? l.opacity : 0.42,
      pattern: (l && l.pattern) ? String(l.pattern) : "solid",
      note: Object.assign({ itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" }, (l && l.note) || {})
    }));
    if (out.layers.length > 0 && out.layers.every((l) => !l.visible)) {
      out.layers.forEach((l) => { l.visible = true; });
    }
    if (!out.layers.some((l) => l.id === out.activeLayerId)) {
      out.activeLayerId = out.layers[0].id;
    }
    out.lassoMode = (obj.lassoMode === "straight") ? "straight" : "freehand";
    out.spen = Object.assign(createInitialState().spen, obj.spen || {});
    if (!(typeof out.worldW === "number" && isFinite(out.worldW) && out.worldW > 0)) out.worldW = DEFAULT_WORLD_W;
    if (!(typeof out.worldH === "number" && isFinite(out.worldH) && out.worldH > 0)) out.worldH = DEFAULT_WORLD_H;
    if (!(typeof out.mmPerWorldPx === "number" && isFinite(out.mmPerWorldPx) && out.mmPerWorldPx > 0)) out.mmPerWorldPx = DEFAULT_MM_PER_PT;
    if (!out.h2Bbox || !(out.h2Bbox.w > 0) || !(out.h2Bbox.h > 0)) {
      out.h2Bbox = { ...DEFAULT_H2_BBOX };
    } else {
      const bx = Math.max(0, Math.min(out.worldW - 10, Number(out.h2Bbox.x) || 0));
      const by = Math.max(0, Math.min(out.worldH - 10, Number(out.h2Bbox.y) || 0));
      out.h2Bbox = {
        x: bx, y: by,
        w: Math.max(10, Math.min(out.worldW - bx, Number(out.h2Bbox.w) || DEFAULT_H2_BBOX.w)),
        h: Math.max(10, Math.min(out.worldH - by, Number(out.h2Bbox.h) || DEFAULT_H2_BBOX.h))
      };
    }
    const hasValidView = !!(obj.view && typeof obj.view.zoom === "number" && isFinite(obj.view.zoom) && obj.view.zoom > 0 &&
      typeof obj.view.panX === "number" && isFinite(obj.view.panX) &&
      typeof obj.view.panY === "number" && isFinite(obj.view.panY));
    out.view = hasValidView
      ? { zoom: Math.max(0.08, Math.min(8, obj.view.zoom)), panX: obj.view.panX, panY: obj.view.panY }
      : { ...createInitialState().view };
    out.inkMode = (obj.inkMode === "keyboard") ? "keyboard" : "pen";
    out.inkTextSize = (obj.inkTextSize === "sm" || obj.inkTextSize === "lg") ? obj.inkTextSize : "md";
    out.regions = Array.isArray(obj.regions) ? obj.regions.filter((r) => r && Array.isArray(r.points) && r.points.length >= 3) : [];
    out.inks = Array.isArray(obj.inks) ? obj.inks.filter((k) => k && Array.isArray(k.points) && k.points.length >= 2) : [];
    out.pins = Array.isArray(obj.pins) ? obj.pins.filter((p) => p && typeof p.x === "number" && typeof p.y === "number").map((p) => ({
      ...p,
      text: String(p.text || ""),
      fontSize: (p.fontSize === "sm" || p.fontSize === "lg") ? p.fontSize : "md",
      status: (p.status === "open" || p.status === "fixing" || p.status === "done") ? p.status : "info",
      photos: Array.isArray(p.photos) ? p.photos.filter((ph) => ph && typeof ph.dataUrl === "string").slice(0, 4) : [],
      updatedAt: Number(p.updatedAt) || Date.now()
    })) : [];
    out.progressTasks = Array.isArray(obj.progressTasks) ? obj.progressTasks.filter((t) => t && typeof t === "object").map((t, idx) => ({
      id: t.id ? String(t.id) : ("pt_" + Date.now() + "_" + idx),
      name: String(t.name || "").trim() || ("Hạng mục " + (idx + 1)),
      zone: String(t.zone || ""),
      layerId: t.layerId ? String(t.layerId) : "",
      team: String(t.team || ""),
      status: normalizeProgressStatus(t.status),
      progress: Math.max(0, Math.min(100, Math.round(Number(t.progress) || 0))),
      planQty: Math.max(0, Number(t.planQty) || 0),
      doneQty: Math.max(0, Number(t.doneQty) || 0),
      unit: String(t.unit || "m²"),
      estManDays: Math.max(0, Number(t.estManDays) || 0),
      startDate: String(t.startDate || ""),
      dueDate: String(t.dueDate || ""),
      note: String(t.note || ""),
      updatedAt: Number(t.updatedAt) || Date.now()
    })) : [];
    out.laborLogs = Array.isArray(obj.laborLogs) ? obj.laborLogs.filter((l) => l && typeof l === "object").map((l, idx) => ({
      id: l.id ? String(l.id) : ("lb_" + Date.now() + "_" + idx),
      date: String(l.date || todayIsoDate()),
      team: String(l.team || ""),
      taskId: l.taskId ? String(l.taskId) : "",
      workName: String(l.workName || "").trim() || "Công việc thi công",
      workers: Math.max(0.5, Number(l.workers) || 1),
      hoursPerWorker: Math.max(0, Math.min(24, (l.hoursPerWorker !== undefined && l.hoursPerWorker !== "") ? Number(l.hoursPerWorker) : 8)),
      otWorkers: Math.max(0, Number(l.otWorkers) || 0),
      otHours: Math.max(0, Math.min(16, Number(l.otHours) || 0)),
      otMultiplier: Math.max(0, (l.otMultiplier !== undefined && l.otMultiplier !== "" && isFinite(Number(l.otMultiplier))) ? Number(l.otMultiplier) : 1.5),
      wagePerDay: Math.max(0, Number(l.wagePerDay) || 0),
      qtyDone: Math.max(0, Number(l.qtyDone) || 0),
      unit: String(l.unit || "m²"),
      normPerManDay: Math.max(0, Number(l.normPerManDay) || 0),
      costType: l.costType === "rework" ? "rework" : "production",
      note: String(l.note || ""),
      updatedAt: Number(l.updatedAt) || Date.now()
    })) : [];
    out.workerDirectory = Array.isArray(obj.workerDirectory) ? obj.workerDirectory.filter((w) => w && typeof w === "object").map((w, idx) => ({
      id: w.id ? String(w.id) : ("wk_" + Date.now() + "_" + idx),
      name: String(w.name || "").trim() || ("Công nhân #" + (idx + 1)),
      code: String(w.code || "").trim(),
      team: String(w.team || "").trim(),
      trade: String(w.trade || "").trim(),
      wagePerDay: Math.max(0, Number(w.wagePerDay) || 450000),
      avatar: typeof w.avatar === "string" ? w.avatar : "",
      note: String(w.note || "").trim(),
      updatedAt: Number(w.updatedAt) || Date.now()
    })) : [];
    out.attendanceDays = {};
    if (obj.attendanceDays && typeof obj.attendanceDays === "object" && !Array.isArray(obj.attendanceDays)) {
      Object.keys(obj.attendanceDays).forEach((dKey) => {
        const d = obj.attendanceDays[dKey];
        if (!d || typeof d !== "object") return;
        const normCrops = (arr) => Array.isArray(arr) ? arr.filter((c) => c && typeof c === "object").map((c, ci) => ({
          id: c.id ? String(c.id) : ("cr_" + Date.now() + "_" + ci),
          box: c.box && typeof c.box === "object" ? { x: Number(c.box.x) || 0, y: Number(c.box.y) || 0, w: Number(c.box.w) || 0, h: Number(c.box.h) || 0 } : { x: 0, y: 0, w: 0, h: 0 },
          thumb: typeof c.thumb === "string" ? c.thumb : "",
          workerId: c.workerId ? String(c.workerId) : "",
          label: String(c.label || "")
        })) : [];
        const recs = {};
        if (d.records && typeof d.records === "object") {
          Object.keys(d.records).forEach((wid) => {
            const r = d.records[wid];
            if (!r || typeof r !== "object") return;
            recs[wid] = {
              workerId: String(r.workerId || wid),
              inTime: String(r.inTime || ""),
              outTime: String(r.outTime || ""),
              inCropThumb: typeof r.inCropThumb === "string" ? r.inCropThumb : "",
              outCropThumb: typeof r.outCropThumb === "string" ? r.outCropThumb : "",
              regHours: Math.max(0, Math.min(24, Number(r.regHours) || 0)),
              otHours: Math.max(0, Math.min(16, Number(r.otHours) || 0)),
              otMultiplier: Math.max(0, (r.otMultiplier !== undefined && r.otMultiplier !== "" && isFinite(Number(r.otMultiplier))) ? Number(r.otMultiplier) : 1.5),
              status: String(r.status || "present"),
              note: String(r.note || "")
            };
          });
        }
        out.attendanceDays[dKey] = {
          inPhoto: typeof d.inPhoto === "string" ? d.inPhoto : "",
          inTime: String(d.inTime || "07:00"),
          inTeam: String(d.inTeam || ""),
          inCrops: normCrops(d.inCrops),
          outPhoto: typeof d.outPhoto === "string" ? d.outPhoto : "",
          outTime: String(d.outTime || "17:00"),
          outTeam: String(d.outTeam || ""),
          outCrops: normCrops(d.outCrops),
          locked: !!d.locked,
          lockedBy: String(d.lockedBy || ""),
          lockedAt: Number(d.lockedAt) || 0,
          records: recs
        };
      });
    }
    out.monthlyPayrollAdj = {};
    if (obj.monthlyPayrollAdj && typeof obj.monthlyPayrollAdj === "object" && !Array.isArray(obj.monthlyPayrollAdj)) {
      Object.keys(obj.monthlyPayrollAdj).forEach((mk) => {
        const mObj = obj.monthlyPayrollAdj[mk];
        if (!mObj || typeof mObj !== "object") return;
        out.monthlyPayrollAdj[mk] = {};
        Object.keys(mObj).forEach((wid) => {
          const a = mObj[wid];
          if (!a || typeof a !== "object") return;
          out.monthlyPayrollAdj[mk][wid] = {
            advance: Math.max(0, Number(a.advance) || 0),
            bonusPenalty: Number(a.bonusPenalty) || 0,
            note: String(a.note || "")
          };
        });
      });
    }
    out.externalCrewLogs = Array.isArray(obj.externalCrewLogs) ? obj.externalCrewLogs.filter((e) => e && typeof e === "object").map((e, idx) => ({
      id: e.id ? String(e.id) : ("ec_" + Date.now() + "_" + idx),
      date: String(e.date || todayIsoDate()),
      teamName: String(e.teamName || "").trim() || ("Tổ tuyển ngoài #" + (idx + 1)),
      workDesc: String(e.workDesc || "").trim(),
      skilledCount: Math.max(0, Number(e.skilledCount) || 0),
      helperCount: Math.max(0, Number(e.helperCount) || 0),
      outCount: (e.outCount !== undefined && e.outCount !== "" && isFinite(Number(e.outCount))) ? Math.max(0, Number(e.outCount)) : null,
      inTime: String(e.inTime || "07:00"),
      outTime: String(e.outTime || "17:00"),
      breakHours: Math.max(0, Math.min(4, Number(e.breakHours !== undefined ? e.breakHours : 1) || 0)),
      regHours: Math.max(0, Math.min(12, Number(e.regHours !== undefined ? e.regHours : 8) || 0)),
      otHours: Math.max(0, Math.min(16, Number(e.otHours) || 0)),
      otMult: Math.max(0, Number(e.otMult !== undefined ? e.otMult : 1.5) || 1.5),
      otSkilled: (e.otSkilled !== undefined && e.otSkilled !== "" && isFinite(Number(e.otSkilled))) ? Math.max(0, Number(e.otSkilled)) : null,
      otHelper: (e.otHelper !== undefined && e.otHelper !== "" && isFinite(Number(e.otHelper))) ? Math.max(0, Number(e.otHelper)) : null,
      skilledWage: Math.max(0, Number(e.skilledWage !== undefined ? e.skilledWage : 550000) || 0),
      helperWage: Math.max(0, Number(e.helperWage !== undefined ? e.helperWage : 380000) || 0),
      inPhoto: typeof e.inPhoto === "string" ? e.inPhoto : "",
      outPhoto: typeof e.outPhoto === "string" ? e.outPhoto : "",
      inDots: Array.isArray(e.inDots) ? e.inDots.filter((d) => d && typeof d === "object").map((d) => ({ x: Number(d.x) || 0, y: Number(d.y) || 0, type: d.type === "helper" ? "helper" : "skilled" })) : [],
      outDots: Array.isArray(e.outDots) ? e.outDots.filter((d) => d && typeof d === "object").map((d) => ({ x: Number(d.x) || 0, y: Number(d.y) || 0, type: d.type === "helper" ? "helper" : "skilled" })) : [],
      outBatches: Array.isArray(e.outBatches) ? e.outBatches.filter((b) => b && typeof b === "object").map((b, bi) => ({
        id: b.id ? String(b.id) : ("ob_" + Date.now() + "_" + bi),
        inTime: String(b.inTime || e.inTime || "07:00"),
        outTime: String(b.outTime || "17:00"),
        skilled: Math.max(0, Number(b.skilled) || 0),
        helper: Math.max(0, Number(b.helper) || 0),
        breakHours: Math.max(0, Math.min(4, Number(b.breakHours !== undefined ? b.breakHours : 1) || 0)),
        regHours: Math.max(0, Math.min(12, Number(b.regHours !== undefined ? b.regHours : 8) || 0)),
        otHours: Math.max(0, Math.min(16, Number(b.otHours) || 0)),
        otMult: Math.max(0, Number(b.otMult !== undefined ? b.otMult : 1.5) || 1.5),
        photo: typeof b.photo === "string" ? b.photo : "",
        note: String(b.note || "").trim()
      })) : [],
      note: String(e.note || "").trim(),
      updatedAt: Number(e.updatedAt) || Date.now()
    })) : [];
    return { normalized: out, hasValidView };
  }

  function importProjectObject(obj, opts) {
    const options = opts || {};
    const prevKey = state.pdfKey;
    const prevName = state.pdfName;
    if (options.fromExternalFile && obj && obj.pdfKey && prevKey && prevKey !== SCRATCH_PDF_KEY && obj.pdfKey !== prevKey) {
      const srcName = obj.pdfName || obj.pdfKey;
      if (!window.confirm("File dự án này được xuất từ bản PDF '" + srcName + "'. Bạn có muốn áp các lớp màu của file này lên bản PDF đang mở ('" + (prevName || prevKey) + "') không?")) {
        return false;
      }
    }
    const res = normalizeProjectState(obj);
    state = res.normalized;
    if (options.preserveCurrentPdfIdentity || (options.fromExternalFile && prevKey && prevKey !== SCRATCH_PDF_KEY)) {
      state.pdfKey = prevKey;
      state.pdfName = prevName;
    }
    selectedId = null; selectedType = null; clearDraft();
    updateDarkBtn();
    if (!pdfPage) {
      const hadBanner = $("emptyBanner").classList.contains("is-open");
      drawFallbackCadGrid();
      if (!hadBanner) $("emptyBanner").classList.remove("is-open");
      $("pdfNameChip").textContent = state.pdfName ? (state.pdfName + " (chưa nạp PDF)") : "Lưới CAD mẫu";
    }
    updateSpenUiFromState();
    updateLabelBtn();
    updateScaleStrip();
    renderAll();
    if (res.hasValidView) applyViewTransform();
    else zoomFit();
    markDirty(true);
    return true;
  }

  // =========================================================================
  // 9. SEPARATED LAYERS VIEW & PNG EXPORT
  // =========================================================================
  function getExportCropBox() {
    if ($("splitCropMode").value === "h2") return state.h2Bbox;
    return { x: 0, y: 0, w: state.worldW, h: state.worldH };
  }

  function drawHatchOnCanvas(ctx, color, pattern, opacity, worldScale) {
    if (pattern === "none") return null;
    if (pattern === "solid") return color;
    const inv = 1 / Math.max(0.05, worldScale || 1);
    const tilePx = 18;
    const p = document.createElement("canvas");
    p.width = tilePx; p.height = tilePx;
    const pc = p.getContext("2d");
    pc.fillStyle = color;
    pc.globalAlpha = 0.16;
    pc.fillRect(0, 0, tilePx, tilePx);
    pc.globalAlpha = Math.min(1, opacity + 0.45);
    pc.strokeStyle = color;
    pc.fillStyle = color;
    if (pattern === "hatch45") {
      pc.lineWidth = 4;
      pc.beginPath(); pc.moveTo(-4, 18); pc.lineTo(18, -4); pc.moveTo(0, 22); pc.lineTo(22, 0); pc.stroke();
    } else if (pattern === "hatch135") {
      pc.lineWidth = 4;
      pc.beginPath(); pc.moveTo(-4, 0); pc.lineTo(18, 22); pc.moveTo(0, -4); pc.lineTo(22, 18); pc.stroke();
    } else if (pattern === "cross") {
      pc.lineWidth = 2.5;
      pc.beginPath(); pc.moveTo(0, 0); pc.lineTo(18, 18); pc.moveTo(18, 0); pc.lineTo(0, 18); pc.stroke();
    } else if (pattern === "dots") {
      pc.beginPath(); pc.arc(9, 9, 3.6, 0, Math.PI * 2); pc.fill();
    }
    const pat = ctx.createPattern(p, "repeat");
    if (pat && typeof DOMMatrix !== "undefined" && pat.setTransform) {
      pat.setTransform(new DOMMatrix().scale(inv, inv));
    }
    return pat;
  }

  function renderLayerToCanvas(canvas, layerOrNull, pdfOpacityPct, includeLegend, targetW) {
    const rawCrop = getExportCropBox();
    const baseCv = $("pdfBaseCanvas");
    const cx = Math.max(0, Math.min(state.worldW - 10, rawCrop.x || 0));
    const cy = Math.max(0, Math.min(state.worldH - 10, rawCrop.y || 0));
    const cw = Math.max(10, Math.min(state.worldW - cx, rawCrop.w || state.worldW));
    const ch = Math.max(10, Math.min(state.worldH - cy, rawCrop.h || state.worldH));
    const crop = { x: cx, y: cy, w: cw, h: ch };
    const scale = targetW / crop.w;
    const mapH = Math.round(crop.h * scale);
    const legendH = (includeLegend && layerOrNull) ? Math.max(54, Math.round(targetW * 0.085)) : 0;
    canvas.width = targetW;
    canvas.height = mapH + legendH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw PDF base crop (clamped safely to canvas pixel bounds for iOS Safari)
    if (pdfOpacityPct > 0 && baseCv.width > 1 && baseCv.height > 1) {
      ctx.save();
      ctx.globalAlpha = pdfOpacityPct / 100;
      const sx = Math.max(0, Math.min(baseCv.width - 1, crop.x * baseCanvasScale));
      const sy = Math.max(0, Math.min(baseCv.height - 1, crop.y * baseCanvasScale));
      const sw = Math.max(1, Math.min(baseCv.width - sx, crop.w * baseCanvasScale));
      const sh = Math.max(1, Math.min(baseCv.height - sy, crop.h * baseCanvasScale));
      ctx.drawImage(baseCv, sx, sy, sw, sh, 0, 0, targetW, mapH);
      ctx.restore();
    }

    // Draw isolated layer shapes
    if (layerOrNull) {
      const l = layerOrNull;
      ctx.save();
      ctx.translate(-crop.x * scale, -crop.y * scale);
      ctx.scale(scale, scale);

      for (const reg of state.regions) {
        if (reg.layerId !== l.id || reg.points.length < 3) continue;
        ctx.beginPath();
        reg.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
        const pat = reg.pattern || l.pattern || "solid";
        if (pat !== "none") {
          ctx.save();
          ctx.globalCompositeOperation = "multiply";
          ctx.globalAlpha = pat === "solid" ? l.opacity : 1;
          ctx.fillStyle = drawHatchOnCanvas(ctx, l.color, pat, l.opacity, scale);
          ctx.fill();
          ctx.restore();
        }
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 2.5 / scale;
        ctx.stroke();
      }

      for (const ink of state.inks) {
        if (ink.layerId !== l.id || ink.points.length < 2) continue;
        ctx.beginPath();
        ink.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = ink.color || l.color;
        ctx.lineWidth = (ink.width || 6);
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.stroke();
      }

      for (const pin of state.pins) {
        if (pin.layerId !== l.id) continue;
        ctx.fillStyle = l.color;
        ctx.beginPath(); ctx.arc(pin.x, pin.y, 6 / scale, 0, Math.PI * 2); ctx.fill();
        ctx.font = "bold " + Math.round(13 / scale) + "px sans-serif";
        ctx.fillStyle = "#0f172a";
        ctx.fillText(pin.text, pin.x + 10 / scale, pin.y - 6 / scale);
      }
      ctx.restore();

      if (legendH > 0) {
        const st = layerStats(l.id);
        const n = l.note || {};
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, mapH, targetW, legendH);
        ctx.fillStyle = l.color;
        ctx.fillRect(0, mapH, 10, legendH);
        ctx.fillStyle = "#ffffff";
        const f1 = Math.max(13, Math.round(legendH * 0.3));
        const f2 = Math.max(11, Math.round(legendH * 0.24));
        ctx.font = "bold " + f1 + "px sans-serif";
        ctx.fillText(l.name.toUpperCase() + " — " + st.totalM2.toFixed(2) + " m² (" + st.count + " vùng)" +
          (n.itemName ? " · " + n.itemName : ""), 22, mapH + f1 + 8);
        ctx.fillStyle = "#cbd5e1";
        ctx.font = f2 + "px sans-serif";
        ctx.fillText(
          "Tổ đội: " + (n.team || "—") +
          " | Cao độ: " + (n.elevation || "—") +
          " | " + (n.status || "Chưa làm") + " (" + (n.progress || 0) + "%)" +
          (n.detail ? " | " + n.detail : ""),
          22, mapH + f1 + f2 + 16
        );
      }
    }
  }

  async function renderLayerHighResToCanvas(canvas, layerOrNull, pdfOpacityPct, includeLegend, desiredW) {
    const rawCrop = getExportCropBox();
    const cx = Math.max(0, Math.min(state.worldW - 10, rawCrop.x || 0));
    const cy = Math.max(0, Math.min(state.worldH - 10, rawCrop.y || 0));
    const cw = Math.max(10, Math.min(state.worldW - cx, rawCrop.w || state.worldW));
    const ch = Math.max(10, Math.min(state.worldH - cy, rawCrop.h || state.worldH));
    const crop = { x: cx, y: cy, w: cw, h: ch };
    const targetW = computeSafeTargetW(desiredW || 2800, crop.h / Math.max(1, crop.w));
    const scale = targetW / crop.w;
    const mapH = Math.max(120, Math.round(crop.h * scale));
    const legendH = (includeLegend && layerOrNull) ? Math.max(54, Math.round(targetW * 0.085)) : 0;
    canvas.width = targetW;
    canvas.height = mapH + legendH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (pdfOpacityPct > 0) {
      let drewVector = false;
      if (pdfPage) {
        try {
          const pdfOff = document.createElement("canvas");
          pdfOff.width = targetW;
          pdfOff.height = mapH;
          const pctx = pdfOff.getContext("2d", { alpha: false });
          pctx.fillStyle = "#ffffff";
          pctx.fillRect(0, 0, targetW, mapH);
          const vp = pdfPage.getViewport({ scale: 1.0 });
          await pdfPage.render({
            canvasContext: pctx,
            viewport: vp,
            transform: [scale, 0, 0, scale, -crop.x * scale, -crop.y * scale]
          }).promise;
          ctx.save();
          ctx.globalAlpha = pdfOpacityPct / 100;
          ctx.drawImage(pdfOff, 0, 0);
          ctx.restore();
          drewVector = true;
        } catch (_) {}
      }
      if (!drewVector) {
        const baseCv = $("pdfBaseCanvas");
        if (baseCv && baseCv.width > 1 && baseCv.height > 1) {
          ctx.save();
          ctx.globalAlpha = pdfOpacityPct / 100;
          const sx = Math.max(0, Math.min(baseCv.width - 1, crop.x * baseCanvasScale));
          const sy = Math.max(0, Math.min(baseCv.height - 1, crop.y * baseCanvasScale));
          const sw = Math.max(1, Math.min(baseCv.width - sx, crop.w * baseCanvasScale));
          const sh = Math.max(1, Math.min(baseCv.height - sy, crop.h * baseCanvasScale));
          ctx.drawImage(baseCv, sx, sy, sw, sh, 0, 0, targetW, mapH);
          ctx.restore();
        }
      }
    }

    if (layerOrNull) {
      const l = layerOrNull;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, targetW, mapH);
      ctx.clip();
      ctx.translate(-crop.x * scale, -crop.y * scale);
      ctx.scale(scale, scale);

      for (const reg of state.regions) {
        if (reg.layerId !== l.id || reg.points.length < 3) continue;
        ctx.beginPath();
        reg.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
        const pat = reg.pattern || l.pattern || "solid";
        if (pat !== "none") {
          ctx.save();
          ctx.globalCompositeOperation = "multiply";
          ctx.globalAlpha = pat === "solid" ? l.opacity : 1;
          ctx.fillStyle = drawHatchOnCanvas(ctx, l.color, pat, l.opacity, scale);
          ctx.fill();
          ctx.restore();
        }
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 2.5 / scale;
        ctx.stroke();
      }

      for (const ink of state.inks) {
        if (ink.layerId !== l.id || ink.points.length < 2) continue;
        ctx.beginPath();
        ink.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = ink.color || l.color;
        ctx.lineWidth = (ink.width || 6);
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.stroke();
      }

      for (const pin of state.pins) {
        if (pin.layerId !== l.id) continue;
        ctx.fillStyle = l.color;
        ctx.beginPath(); ctx.arc(pin.x, pin.y, 6 / scale, 0, Math.PI * 2); ctx.fill();
        ctx.font = "bold " + Math.round(13 / scale) + "px sans-serif";
        ctx.fillStyle = "#0f172a";
        ctx.fillText(pin.text, pin.x + 10 / scale, pin.y - 6 / scale);
      }
      ctx.restore();

      if (legendH > 0) {
        const st = layerStats(l.id);
        const n = l.note || {};
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(0, mapH, targetW, legendH);
        ctx.fillStyle = l.color;
        ctx.fillRect(0, mapH, 10, legendH);
        ctx.fillStyle = "#ffffff";
        const f1 = Math.max(13, Math.round(legendH * 0.3));
        const f2 = Math.max(11, Math.round(legendH * 0.24));
        ctx.font = "bold " + f1 + "px sans-serif";
        ctx.fillText(l.name.toUpperCase() + " — " + st.totalM2.toFixed(2) + " m² (" + st.count + " vùng)" +
          (n.itemName ? " · " + n.itemName : ""), 22, mapH + f1 + 8);
        ctx.fillStyle = "#cbd5e1";
        ctx.font = f2 + "px sans-serif";
        ctx.fillText(
          "Tổ đội: " + (n.team || "—") +
          " | Cao độ: " + (n.elevation || "—") +
          " | " + (n.status || "Chưa làm") + " (" + (n.progress || 0) + "%)" +
          (n.detail ? " | " + n.detail : ""),
          22, mapH + f1 + f2 + 16
        );
      }
    }
  }

  function isIosDevice() {
    try {
      const ua = navigator.userAgent || "";
      return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    } catch (_) { return false; }
  }

  function formatBytesLabel(byteLen) {
    const n = Number(byteLen) || 0;
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + " MB";
    return Math.max(1, Math.round(n / 1024)) + " KB";
  }

  function clearPendingExportUrls() {
    if (!pendingExport) return;
    const oldView = pendingExport.viewUrl;
    const oldDl = pendingExport.downloadUrl;
    setTimeout(() => {
      try { if (oldView) URL.revokeObjectURL(oldView); } catch (_) {}
      try { if (oldDl) URL.revokeObjectURL(oldDl); } catch (_) {}
    }, 30000);
    pendingExport = null;
  }

  function triggerAnchorDownload(url, filename) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (_) {}
    }, 100);
  }

  function openFileReadyModal(bytes, mime, filename) {
    clearPendingExportUrls();
    const viewBlob = new Blob([bytes], { type: mime });
    // application/octet-stream tells iOS Safari to show a Download prompt instead of hijacking the tab
    const dlBlob = new Blob([bytes], { type: "application/octet-stream" });
    const viewUrl = URL.createObjectURL(viewBlob);
    const downloadUrl = URL.createObjectURL(dlBlob);
    pendingExport = { bytes, mime, filename, viewUrl, downloadUrl };

    if ($("fileReadyName")) $("fileReadyName").textContent = filename;
    const kind = mime === "application/pdf" ? "PDF" : (mime === "image/png" ? "PNG" : "File");
    if ($("fileReadyMeta")) $("fileReadyMeta").textContent = formatBytesLabel(bytes.byteLength || bytes.length) + " · " + kind;

    const canNativeShare = typeof navigator.share === "function";
    if ($("btnFileReadyShare")) {
      $("btnFileReadyShare").style.display = canNativeShare ? "" : "none";
    }
    openModal("modalFileReady");
  }

  function downloadCanvasPng(canvas, filename, opts) {
    const o = opts || {};
    try {
      const dataUrl = canvas.toDataURL("image/png");
      if (isIosDevice() && !o.skipIosModal) {
        const bytes = dataUrlToUint8Array(dataUrl);
        openFileReadyModal(bytes, "image/png", filename);
        return "ios_modal";
      }
      const bytes = dataUrlToUint8Array(dataUrl);
      const blob = new Blob([bytes], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      triggerAnchorDownload(url, filename);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
      return true;
    } catch (_) {
      showToast("Trình duyệt chặn tải PNG trực tiếp — hãy dùng Chrome/Safari");
      return false;
    }
  }

  function dataUrlToUint8Array(dataUrl) {
    const comma = dataUrl.indexOf(",");
    const bin = atob(comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function getPdfPageSizePt(paperKey, pxW, pxH) {
    if (paperKey === "a4l") return { w: 841.89, h: 595.28, margin: 18 };
    if (paperKey === "a3l") return { w: 1190.55, h: 841.89, margin: 20 };
    if (paperKey === "a4p") return { w: 595.28, h: 841.89, margin: 18 };
    // Auto: match exact aspect ratio with longest edge ~841.89 pt (A4)
    const maxPt = 841.89;
    const ratio = (pxW > 0 && pxH > 0) ? (pxW / pxH) : 1.414;
    if (ratio >= 1) return { w: maxPt, h: Math.max(120, maxPt / ratio), margin: 0 };
    return { w: Math.max(120, maxPt * ratio), h: maxPt, margin: 0 };
  }

  function buildPdfFromJpegPages(pages) {
    const enc = new TextEncoder();
    const chunks = [];
    let bytePos = 0;
    const pushStr = (s) => {
      const b = enc.encode(s);
      chunks.push(b);
      bytePos += b.length;
    };
    const pushBytes = (b) => {
      chunks.push(b);
      bytePos += b.length;
    };

    // PDF 1.4 header + binary marker
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const n = pages.length;
    const totalObjs = 2 + n * 3;
    const offsets = new Array(totalObjs + 1).fill(0);

    offsets[1] = bytePos;
    pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    const kids = [];
    for (let i = 0; i < n; i++) kids.push((3 + i * 3) + " 0 R");
    offsets[2] = bytePos;
    pushStr("2 0 obj\n<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + n + " >>\nendobj\n");

    for (let i = 0; i < n; i++) {
      const pg = pages[i];
      const pId = 3 + i * 3;
      const imId = 4 + i * 3;
      const cId = 5 + i * 3;
      const pw = Number(pg.pageWpt.toFixed(2));
      const ph = Number(pg.pageHpt.toFixed(2));
      const margin = pg.margin || 0;
      const availW = Math.max(10, pw - margin * 2);
      const availH = Math.max(10, ph - margin * 2);
      const s = Math.min(availW / pg.pxW, availH / pg.pxH);
      const dw = Number((pg.pxW * s).toFixed(2));
      const dh = Number((pg.pxH * s).toFixed(2));
      const dx = Number(((pw - dw) * 0.5).toFixed(2));
      const dy = Number(((ph - dh) * 0.5).toFixed(2));

      offsets[pId] = bytePos;
      pushStr(
        pId + " 0 obj\n" +
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pw + " " + ph + "] " +
        "/Resources << /XObject << /Im0 " + imId + " 0 R >> >> " +
        "/Contents " + cId + " 0 R >>\nendobj\n"
      );

      offsets[imId] = bytePos;
      pushStr(
        imId + " 0 obj\n" +
        "<< /Type /XObject /Subtype /Image /Width " + pg.pxW + " /Height " + pg.pxH + " " +
        "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + pg.jpegBytes.length + " >>\nstream\n"
      );
      pushBytes(pg.jpegBytes);
      pushStr("\nendstream\nendobj\n");

      const content = "q " + dw + " 0 0 " + dh + " " + dx + " " + dy + " cm /Im0 Do Q\n";
      offsets[cId] = bytePos;
      pushStr(cId + " 0 obj\n<< /Length " + content.length + " >>\nstream\n" + content + "endstream\nendobj\n");
    }

    const xrefPos = bytePos;
    pushStr("xref\n0 " + (totalObjs + 1) + "\n");
    pushStr("0000000000 65535 f \n");
    for (let oid = 1; oid <= totalObjs; oid++) {
      pushStr(String(offsets[oid]).padStart(10, "0") + " 00000 n \n");
    }
    pushStr("trailer\n<< /Size " + (totalObjs + 1) + " /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF\n");

    const out = new Uint8Array(bytePos);
    let cursor = 0;
    for (const c of chunks) {
      out.set(c, cursor);
      cursor += c.length;
    }
    return out;
  }

  function downloadPdfBytes(pdfBytes, filename) {
    try {
      if (isIosDevice()) {
        openFileReadyModal(pdfBytes, "application/pdf", filename);
        return "ios_modal";
      }
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      triggerAnchorDownload(url, filename);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
      return true;
    } catch (_) {
      showToast("Trình duyệt chặn tải PDF trực tiếp — hãy dùng nút In trực tiếp -> Lưu thành PDF", 4200);
      return false;
    }
  }

  function getDrawExportCropBox(cropMode) {
    if (cropMode === "h2") return state.h2Bbox;
    if (cropMode === "view") {
      const r = $("stage").getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        const tl = screenToWorld(0, 0);
        const br = screenToWorld(r.width, r.height);
        const x1 = Math.max(0, Math.min(state.worldW, tl.x));
        const y1 = Math.max(0, Math.min(state.worldH, tl.y));
        const x2 = Math.max(0, Math.min(state.worldW, br.x));
        const y2 = Math.max(0, Math.min(state.worldH, br.y));
        if ((x2 - x1) > 20 && (y2 - y1) > 20) {
          return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
        }
      }
    }
    return { x: 0, y: 0, w: state.worldW, h: state.worldH };
  }

  function getDrawExportOptions() {
    return {
      quality: $("drawExpQuality") ? $("drawExpQuality").value : "vector",
      cropMode: $("drawExpCrop") ? $("drawExpCrop").value : "full",
      paper: $("drawExpPaper") ? $("drawExpPaper").value : "auto",
      pdfOpacityPct: $("drawExpPdfOpacity") ? parseInt($("drawExpPdfOpacity").value, 10) : 100,
      layersMode: $("drawExpLayers") ? $("drawExpLayers").value : "visible",
      includeLegend: $("drawExpIncludeLegend") ? $("drawExpIncludeLegend").checked : true,
      showLabels: $("drawExpShowLabels") ? $("drawExpShowLabels").checked : (state.labelMode !== "off"),
      lightPaper: $("drawExpLightPaper") ? $("drawExpLightPaper").checked : true
    };
  }

  async function renderCompositeToCanvas(canvas, opts) {
    const o = Object.assign({
      cropMode: "full",
      pdfOpacityPct: 100,
      layersMode: "visible",
      includeLegend: true,
      showLabels: false,
      lightPaper: true,
      targetW: 2200,
      highResPdf: false
    }, opts || {});

    const rawCrop = getDrawExportCropBox(o.cropMode);
    const cx = Math.max(0, Math.min(state.worldW - 10, rawCrop.x || 0));
    const cy = Math.max(0, Math.min(state.worldH - 10, rawCrop.y || 0));
    const cw = Math.max(10, Math.min(state.worldW - cx, rawCrop.w || state.worldW));
    const ch = Math.max(10, Math.min(state.worldH - cy, rawCrop.h || state.worldH));
    const crop = { x: cx, y: cy, w: cw, h: ch };

    const targetW = Math.max(320, Math.round(o.targetW || 2200));
    const scale = targetW / crop.w;
    const mapH = Math.max(160, Math.round(crop.h * scale));

    const includedLayers = (o.layersMode === "all")
      ? state.layers.slice()
      : state.layers.filter((l) => l.visible);
    const includedMap = new Map(includedLayers.map((l) => [l.id, l]));

    const legendLayers = includedLayers.filter((l) => {
      const st = layerStats(l.id);
      const n = l.note || {};
      const hasInk = state.inks.some((k) => k.layerId === l.id);
      const hasPin = state.pins.some((p) => p.layerId === l.id);
      return st.count > 0 || hasInk || hasPin || !!(n.itemName || n.team || n.detail);
    });

    const headerH = o.includeLegend ? Math.max(38, Math.round(targetW * 0.036)) : 0;
    const rowH = Math.max(24, Math.round(targetW * 0.024));
    const legendCols = targetW >= 1100 ? 2 : 1;
    const legendRows = legendLayers.length > 0 ? Math.ceil(legendLayers.length / legendCols) : 0;
    const legendH = (o.includeLegend && legendRows > 0) ? (legendRows * rowH + Math.round(rowH * 0.7)) : 0;

    canvas.width = targetW;
    canvas.height = headerH + mapH + legendH;
    const ctx = canvas.getContext("2d");
    const isDarkBg = !o.lightPaper;

    ctx.fillStyle = isDarkBg ? "#0a0f18" : "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 1) Top header bar (file name, scale, total painted area, date)
    if (headerH > 0) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, targetW, headerH);
      const totalM2 = includedLayers.reduce((sum, l) => sum + layerStats(l.id).totalM2, 0);
      const totalRegs = includedLayers.reduce((sum, l) => sum + layerStats(l.id).count, 0);
      const titleFont = Math.max(11, Math.round(headerH * 0.42));
      const subFont = Math.max(9, Math.round(headerH * 0.34));
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold " + titleFont + "px sans-serif";
      const docTitle = state.pdfName || "Lưới CAD mẫu";
      ctx.fillText(docTitle + " — " + totalRegs + " vùng (" + totalM2.toFixed(2) + " m²)", 14, Math.round(headerH * 0.66));
      ctx.fillStyle = "#94a3b8";
      ctx.font = subFont + "px sans-serif";
      const meta = "Tỉ lệ: 1pt = " + state.mmPerWorldPx.toFixed(2) + " mm  |  " + new Date().toLocaleDateString("vi-VN");
      const metaW = ctx.measureText(meta).width;
      if (metaW < targetW * 0.48) {
        ctx.fillText(meta, targetW - metaW - 14, Math.round(headerH * 0.66));
      }
    }

    // 2) Draw PDF background (high-res direct vector render when exporting/printing, fast fallback otherwise)
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, headerH, targetW, mapH);
    ctx.clip();

    if (o.pdfOpacityPct > 0) {
      let drewVector = false;
      if (o.highResPdf && pdfPage) {
        try {
          const pdfOff = document.createElement("canvas");
          pdfOff.width = targetW;
          pdfOff.height = mapH;
          const pctx = pdfOff.getContext("2d", { alpha: false });
          pctx.fillStyle = "#ffffff";
          pctx.fillRect(0, 0, targetW, mapH);
          const vp = pdfPage.getViewport({ scale: 1.0 });
          await pdfPage.render({
            canvasContext: pctx,
            viewport: vp,
            transform: [scale, 0, 0, scale, -crop.x * scale, -crop.y * scale]
          }).promise;
          ctx.save();
          ctx.globalAlpha = o.pdfOpacityPct / 100;
          if (isDarkBg && "filter" in ctx) {
            ctx.filter = "invert(0.92) hue-rotate(180deg) contrast(1.06)";
          }
          ctx.drawImage(pdfOff, 0, headerH);
          ctx.restore();
          drewVector = true;
        } catch (_) { /* fallback to base canvas */ }
      }
      if (!drewVector) {
        const baseCv = $("pdfBaseCanvas");
        if (baseCv && baseCv.width > 1 && baseCv.height > 1) {
          ctx.save();
          ctx.globalAlpha = o.pdfOpacityPct / 100;
          if (isDarkBg && "filter" in ctx) {
            ctx.filter = "invert(0.92) hue-rotate(180deg) contrast(1.06)";
          }
          const sx = Math.max(0, Math.min(baseCv.width - 1, crop.x * baseCanvasScale));
          const sy = Math.max(0, Math.min(baseCv.height - 1, crop.y * baseCanvasScale));
          const sw = Math.max(1, Math.min(baseCv.width - sx, crop.w * baseCanvasScale));
          const sh = Math.max(1, Math.min(baseCv.height - sy, crop.h * baseCanvasScale));
          ctx.drawImage(baseCv, sx, sy, sw, sh, 0, headerH, targetW, mapH);
          ctx.restore();
        }
      }
    }

    // 3) Draw all included color layers (regions, inks, pins, optional labels)
    ctx.save();
    ctx.translate(-crop.x * scale, headerH - crop.y * scale);
    ctx.scale(scale, scale);

    const blendOp = isDarkBg ? "screen" : "multiply";

    for (const reg of state.regions) {
      const l = includedMap.get(reg.layerId);
      if (!l || !reg.points || reg.points.length < 3) continue;
      ctx.beginPath();
      reg.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      const pat = reg.pattern || l.pattern || "solid";
      if (pat !== "none") {
        ctx.save();
        ctx.globalCompositeOperation = blendOp;
        ctx.globalAlpha = pat === "solid" ? l.opacity : 1;
        ctx.fillStyle = drawHatchOnCanvas(ctx, l.color, pat, l.opacity, scale);
        ctx.fill();
        ctx.restore();
      }
      ctx.strokeStyle = l.color;
      ctx.lineWidth = Math.max(1.5, 2.2 / scale);
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    for (const ink of state.inks) {
      const l = includedMap.get(ink.layerId);
      if (!l || !ink.points || ink.points.length < 2) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, l.opacity + 0.45);
      ctx.strokeStyle = ink.color || l.color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (state.spen.pressureSmooth && ink.points.some((p) => p.p && Math.abs(p.p - 0.5) > 0.05)) {
        for (let i = 0; i < ink.points.length - 1; i++) {
          const a = ink.points[i], b = ink.points[i + 1];
          const pr = ((a.p || 0.5) + (b.p || 0.5)) * 0.5;
          ctx.lineWidth = Math.max(1, (ink.width || 6) * (0.4 + pr * 1.4));
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      } else {
        ctx.lineWidth = ink.width || 6;
        ctx.beginPath();
        ink.points.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Optional region labels
    if (o.showLabels) {
      const lblPx = Math.max(10, Math.round(targetW * 0.0085));
      const lblWorld = lblPx / scale;
      ctx.font = "bold " + lblWorld.toFixed(2) + "px sans-serif";
      ctx.textBaseline = "middle";
      for (const reg of state.regions) {
        const l = includedMap.get(reg.layerId);
        if (!l || !reg.points || reg.points.length < 3) continue;
        const c = polyCentroid(reg.points);
        const area = worldAreaToM2(polyAreaWorld(reg.points));
        const txt = reg.name + " · " + area.toFixed(1) + " m²";
        const tw = ctx.measureText(txt).width;
        const padX = lblWorld * 0.45;
        const bh = lblWorld * 1.65;
        ctx.fillStyle = "rgba(15,23,42,0.86)";
        ctx.fillRect(c.x - tw * 0.5 - padX, c.y - bh * 0.5, tw + padX * 2, bh);
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 1.2 / scale;
        ctx.strokeRect(c.x - tw * 0.5 - padX, c.y - bh * 0.5, tw + padX * 2, bh);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(txt, c.x - tw * 0.5, c.y);
      }
      ctx.textBaseline = "alphabetic";
    }

    // Text Pins
    const basePinPx = Math.max(10, Math.round(targetW * 0.009));
    for (const pin of state.pins) {
      const l = includedMap.get(pin.layerId);
      if (!l) continue;
      const sizeMul = pin.fontSize === "lg" ? 1.32 : (pin.fontSize === "sm" ? 0.85 : 1.0);
      const pinWorld = (basePinPx * sizeMul) / scale;
      ctx.font = "bold " + pinWorld.toFixed(2) + "px sans-serif";
      const lines = String(pin.text || "").split(/\r?\n/).map((ln) => ln.slice(0, 60)).slice(0, 8);
      let tw = pinWorld * 3;
      for (const ln of lines) tw = Math.max(tw, ctx.measureText(ln).width);
      const pad = pinWorld * 0.45;
      const lineH = pinWorld * 1.35;
      const bh = lines.length * lineH + pad * 1.5;
      ctx.fillStyle = "rgba(15,23,42,0.9)";
      ctx.fillRect(pin.x, pin.y - bh, tw + pad * 2, bh);
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 1.5 / scale;
      ctx.strokeRect(pin.x, pin.y - bh, tw + pad * 2, bh);
      ctx.fillStyle = l.color;
      ctx.beginPath(); ctx.arc(pin.x, pin.y, 4 / scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      for (let li = 0; li < lines.length; li++) {
        ctx.fillText(lines[li], pin.x + pad, pin.y - bh + pad * 0.75 + pinWorld + li * lineH);
      }
    }

    ctx.restore();
    ctx.restore();

    // 4) Bottom color legend band
    if (legendH > 0) {
      const y0 = headerH + mapH;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, y0, targetW, legendH);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, y0); ctx.lineTo(targetW, y0); ctx.stroke();

      const colW = targetW / legendCols;
      const fSize = Math.max(10, Math.round(rowH * 0.48));
      const swSize = Math.max(10, Math.round(rowH * 0.48));
      const padTop = Math.round(rowH * 0.35);

      legendLayers.forEach((l, idx) => {
        const col = idx % legendCols;
        const row = Math.floor(idx / legendCols);
        const rx = Math.round(col * colW) + 14;
        const ry = y0 + padTop + row * rowH;
        const st = layerStats(l.id);
        const n = l.note || {};

        ctx.fillStyle = l.color;
        ctx.fillRect(rx, ry + Math.round((rowH - swSize) * 0.3), swSize, swSize);
        ctx.fillStyle = "#f8fafc";
        ctx.font = "bold " + fSize + "px sans-serif";
        const head = l.name + " (" + st.count + " vùng · " + st.totalM2.toFixed(1) + " m²)";
        const subParts = [];
        if (n.itemName) subParts.push(n.itemName);
        if (n.team) subParts.push(n.team);
        if (n.elevation) subParts.push("CĐ: " + n.elevation);
        if (n.status && n.status !== "Chưa làm") subParts.push(n.status + " " + (n.progress || 0) + "%");
        else if (n.progress > 0) subParts.push(n.progress + "%");
        if (n.detail) subParts.push(n.detail);
        const fullTxt = subParts.length ? (head + " — " + subParts.join(" · ")) : head;

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx + swSize + 8, ry, colW - swSize - 28, rowH);
        ctx.clip();
        ctx.fillText(fullTxt, rx + swSize + 8, ry + Math.round(rowH * 0.62));
        ctx.restore();
      });
    }
  }

  let drawExportPreviewTimer = null;
  function scheduleDrawExportPreview() {
    clearTimeout(drawExportPreviewTimer);
    drawExportPreviewTimer = setTimeout(async () => {
      const cv = $("drawExportPreview");
      if (!cv || !$("modalExportDraw").classList.contains("is-open")) return;
      const opts = getDrawExportOptions();
      if ($("drawExpPdfOpacityVal")) $("drawExpPdfOpacityVal").textContent = opts.pdfOpacityPct + "%";
      await renderCompositeToCanvas(cv, Object.assign({}, opts, { targetW: 540, highResPdf: false }));
    }, 30);
  }

  function openDrawExportModal() {
    if ($("drawExpShowLabels")) $("drawExpShowLabels").checked = (state.labelMode !== "off");
    if ($("drawExpPdfOpacityVal") && $("drawExpPdfOpacity")) {
      $("drawExpPdfOpacityVal").textContent = $("drawExpPdfOpacity").value + "%";
    }
    openModal("modalExportDraw");
    scheduleDrawExportPreview();
  }

  function setExportBusy(busy) {
    ["btnDrawExportPdf", "btnDrawPrintNow", "btnDrawExportPng"].forEach((id) => {
      const b = $(id);
      if (b) b.disabled = !!busy;
    });
  }

  function computeSafeTargetW(desiredW, aspectHOverW) {
    const ratio = Math.max(0.25, Math.min(4, aspectHOverW || 0.707));
    const maxPixels = isIosDevice() ? 13500000 : 26000000;
    const maxDim = isIosDevice() ? 3800 : 4800;
    const byPixels = Math.floor(Math.sqrt(maxPixels / ratio));
    return Math.max(800, Math.min(desiredW || 3600, maxDim, byPixels));
  }

  function hexToRgb01(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || "#38bdf8").trim());
    if (!m) return { r: 0.22, g: 0.74, b: 0.97 };
    return {
      r: parseInt(m[1], 16) / 255,
      g: parseInt(m[2], 16) / 255,
      b: parseInt(m[3], 16) / 255
    };
  }

  function mulMat2D(m1, m2) {
    return [
      m1[0] * m2[0] + m1[2] * m2[1],
      m1[1] * m2[0] + m1[3] * m2[1],
      m1[0] * m2[2] + m1[2] * m2[3],
      m1[1] * m2[2] + m1[3] * m2[3],
      m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
      m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
    ];
  }

  function registerPageResource(outDoc, page, dictName, resName, ref) {
    const PL = window.PDFLib;
    const key = PL.PDFName.of(resName);
    if (dictName === "ExtGState" && typeof page.node.setExtGState === "function") {
      page.node.setExtGState(key, ref);
      return key;
    }
    if (dictName === "XObject" && typeof page.node.setXObject === "function") {
      page.node.setXObject(key, ref);
      return key;
    }
    const resKey = PL.PDFName.of("Resources");
    const subKey = PL.PDFName.of(dictName);
    let res = page.node.lookup(resKey, PL.PDFDict);
    if (!res) {
      res = outDoc.context.obj({});
      page.node.set(resKey, res);
    }
    let sub = res.lookup(subKey, PL.PDFDict);
    if (!sub) {
      sub = outDoc.context.obj({});
      res.set(subKey, sub);
    }
    sub.set(key, ref);
    return key;
  }

  function createGsRegistrar(outDoc, page) {
    const cache = new Map();
    let seq = 1;
    return function getGsName(blendMode, fillOpacity, strokeOpacity) {
      const bm = blendMode || "Normal";
      const ca = Math.max(0, Math.min(1, Number(fillOpacity)));
      const CA = Math.max(0, Math.min(1, Number(strokeOpacity)));
      const keyStr = bm + "_" + ca.toFixed(3) + "_" + CA.toFixed(3);
      if (cache.has(keyStr)) return cache.get(keyStr);
      const PL = window.PDFLib;
      const gsName = "HGS" + (seq++);
      const dictObj = { Type: PL.PDFName.of("ExtGState"), ca, CA };
      if (bm && bm !== "Normal") dictObj.BM = PL.PDFName.of(bm);
      const ref = outDoc.context.register(outDoc.context.obj(dictObj));
      const pdfName = registerPageResource(outDoc, page, "ExtGState", gsName, ref);
      cache.set(keyStr, pdfName);
      return pdfName;
    };
  }

  function renderHeaderStripPngBytes(targetPxW, targetPxH, includedLayers) {
    const cv = document.createElement("canvas");
    cv.width = Math.max(320, Math.round(targetPxW));
    cv.height = Math.max(36, Math.round(targetPxH));
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, cv.width, cv.height);
    const totalM2 = includedLayers.reduce((sum, l) => sum + layerStats(l.id).totalM2, 0);
    const totalRegs = includedLayers.reduce((sum, l) => sum + layerStats(l.id).count, 0);
    const titleFont = Math.max(12, Math.round(cv.height * 0.42));
    const subFont = Math.max(10, Math.round(cv.height * 0.34));
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold " + titleFont + "px sans-serif";
    const docTitle = state.pdfName || "Lưới CAD mẫu";
    ctx.fillText(docTitle + " — " + totalRegs + " vùng (" + totalM2.toFixed(2) + " m²)", Math.round(cv.height * 0.35), Math.round(cv.height * 0.66));
    ctx.fillStyle = "#94a3b8";
    ctx.font = subFont + "px sans-serif";
    const meta = "Tỉ lệ: 1pt = " + state.mmPerWorldPx.toFixed(2) + " mm  |  " + new Date().toLocaleDateString("vi-VN");
    const metaW = ctx.measureText(meta).width;
    if (metaW < cv.width * 0.48) {
      ctx.fillText(meta, cv.width - metaW - Math.round(cv.height * 0.35), Math.round(cv.height * 0.66));
    }
    return dataUrlToUint8Array(cv.toDataURL("image/png"));
  }

  function renderCompositeLegendStripPngBytes(targetPxW, legendLayers, legendCols, rowPxH) {
    const legendRows = Math.ceil(legendLayers.length / legendCols);
    const cv = document.createElement("canvas");
    cv.width = Math.max(320, Math.round(targetPxW));
    cv.height = Math.max(40, Math.round(legendRows * rowPxH + rowPxH * 0.7));
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(cv.width, 1); ctx.stroke();

    const colW = cv.width / legendCols;
    const fSize = Math.max(12, Math.round(rowPxH * 0.48));
    const swSize = Math.max(12, Math.round(rowPxH * 0.48));
    const padTop = Math.round(rowPxH * 0.35);

    legendLayers.forEach((l, idx) => {
      const col = idx % legendCols;
      const row = Math.floor(idx / legendCols);
      const rx = Math.round(col * colW) + Math.round(rowPxH * 0.55);
      const ry = padTop + row * rowPxH;
      const st = layerStats(l.id);
      const n = l.note || {};

      ctx.fillStyle = l.color;
      ctx.fillRect(rx, ry + Math.round((rowPxH - swSize) * 0.3), swSize, swSize);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold " + fSize + "px sans-serif";
      const head = l.name + " (" + st.count + " vùng · " + st.totalM2.toFixed(1) + " m²)";
      const subParts = [];
      if (n.itemName) subParts.push(n.itemName);
      if (n.team) subParts.push(n.team);
      if (n.elevation) subParts.push("CĐ: " + n.elevation);
      if (n.status && n.status !== "Chưa làm") subParts.push(n.status + " " + (n.progress || 0) + "%");
      else if (n.progress > 0) subParts.push(n.progress + "%");
      if (n.detail) subParts.push(n.detail);
      const fullTxt = subParts.length ? (head + " — " + subParts.join(" · ")) : head;

      ctx.save();
      ctx.beginPath();
      ctx.rect(rx + swSize + 10, ry, colW - swSize - Math.round(rowPxH * 1.1), rowPxH);
      ctx.clip();
      ctx.fillText(fullTxt, rx + swSize + 10, ry + Math.round(rowPxH * 0.64));
      ctx.restore();
    });
    return dataUrlToUint8Array(cv.toDataURL("image/png"));
  }

  function renderSingleLayerLegendStripPngBytes(targetPxW, targetPxH, l) {
    const cv = document.createElement("canvas");
    cv.width = Math.max(320, Math.round(targetPxW));
    cv.height = Math.max(54, Math.round(targetPxH));
    const ctx = cv.getContext("2d");
    const st = layerStats(l.id);
    const n = l.note || {};
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = l.color;
    ctx.fillRect(0, 0, Math.max(10, Math.round(cv.width * 0.006)), cv.height);
    ctx.fillStyle = "#ffffff";
    const f1 = Math.max(14, Math.round(cv.height * 0.3));
    const f2 = Math.max(12, Math.round(cv.height * 0.24));
    const padX = Math.max(22, Math.round(cv.width * 0.014));
    ctx.font = "bold " + f1 + "px sans-serif";
    ctx.fillText(l.name.toUpperCase() + " — " + st.totalM2.toFixed(2) + " m² (" + st.count + " vùng)" +
      (n.itemName ? " · " + n.itemName : ""), padX, Math.round(f1 * 1.25));
    ctx.fillStyle = "#cbd5e1";
    ctx.font = f2 + "px sans-serif";
    ctx.fillText(
      "Tổ đội: " + (n.team || "—") +
      " | Cao độ: " + (n.elevation || "—") +
      " | " + (n.status || "Chưa làm") + " (" + (n.progress || 0) + "%)" +
      (n.detail ? " | " + n.detail : ""),
      padX, Math.round(f1 * 1.25 + f2 * 1.35)
    );
    return dataUrlToUint8Array(cv.toDataURL("image/png"));
  }

  function renderTextBadgePng(text, borderColor, bgRgba, fontSizeKey) {
    const scale = 3;
    const baseCss = fontSizeKey === "lg" ? 15 : (fontSizeKey === "sm" ? 10 : 12);
    const fontPx = baseCss * scale;
    const padX = 7 * scale;
    const padY = 5 * scale;
    const lineH = Math.round(fontPx * 1.32);
    const lines = String(text || "").split(/\r?\n/).map((ln) => ln.slice(0, 60)).slice(0, 8);
    const cv = document.createElement("canvas");
    const mctx = cv.getContext("2d");
    mctx.font = "bold " + fontPx + "px sans-serif";
    let tw = 36 * scale;
    for (const ln of lines) tw = Math.max(tw, Math.ceil(mctx.measureText(ln).width));
    cv.width = Math.max(40 * scale, tw + padX * 2);
    cv.height = Math.max(21 * scale, lines.length * lineH + padY * 2);
    const ctx = cv.getContext("2d");
    ctx.fillStyle = bgRgba || "rgba(15,23,42,0.88)";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = borderColor || "#38bdf8";
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeRect(scale * 0.75, scale * 0.75, cv.width - scale * 1.5, cv.height - scale * 1.5);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold " + fontPx + "px sans-serif";
    ctx.textBaseline = "middle";
    for (let li = 0; li < lines.length; li++) {
      ctx.fillText(lines[li], padX, padY + lineH * (li + 0.52));
    }
    return {
      pngBytes: dataUrlToUint8Array(cv.toDataURL("image/png")),
      cssW: cv.width / scale,
      cssH: cv.height / scale
    };
  }

  async function drawVectorPageContent(outDoc, page, embPage, vp1, crop, mapRect, includedLayers, opts) {
    const PL = window.PDFLib;
    const o = opts || {};
    const { mapX, mapY, mapDrawW, mapDrawH } = mapRect;
    const scale = mapDrawW / crop.w;
    const getGs = createGsRegistrar(outDoc, page);
    const xobjName = registerPageResource(outDoc, page, "XObject", "HOrigPage", embPage.ref);

    // 1) White paper background under the map area
    page.pushOperators(
      PL.pushGraphicsState(),
      PL.setFillingRgbColor(1, 1, 1),
      PL.rectangle(mapX, mapY, mapDrawW, mapDrawH),
      PL.fill(),
      PL.popGraphicsState()
    );

    // 2) Draw original 100% vector PDF page clipped to mapRect (supports 0/90/180/270 rot + any CropBox)
    const pdfOpac = (o.pdfOpacityPct !== undefined) ? (o.pdfOpacityPct / 100) : 1;
    if (pdfOpac > 0.005) {
      const vb = vp1.viewBox || [0, 0, state.worldW, state.worldH];
      const mXobjToPdf = [1, 0, 0, 1, vb[0], vb[1]];
      const mWorldToOut = [scale, 0, 0, -scale, mapX - crop.x * scale, mapY + mapDrawH + crop.y * scale];
      const mFinal = mulMat2D(mWorldToOut, mulMat2D(vp1.transform, mXobjToPdf));

      const ops = [
        PL.pushGraphicsState(),
        PL.rectangle(mapX, mapY, mapDrawW, mapDrawH),
        PL.clip(),
        PL.endPath()
      ];
      if (pdfOpac < 0.995) {
        ops.push(PL.setGraphicsState(getGs("Normal", pdfOpac, pdfOpac)));
      }
      ops.push(
        PL.concatTransformationMatrix(mFinal[0], mFinal[1], mFinal[2], mFinal[3], mFinal[4], mFinal[5]),
        PL.drawObject(xobjName),
        PL.popGraphicsState()
      );
      page.pushOperators(...ops);
    }

    if (!includedLayers || includedLayers.length === 0) return;

    const includedMap = new Map(includedLayers.map((l) => [l.id, l]));
    const worldToOut = (p) => ({
      x: mapX + (p.x - crop.x) * scale,
      y: mapY + mapDrawH - (p.y - crop.y) * scale
    });

    // Clip all vector annotations neatly to mapRect
    page.pushOperators(
      PL.pushGraphicsState(),
      PL.rectangle(mapX, mapY, mapDrawW, mapDrawH),
      PL.clip(),
      PL.endPath()
    );

    const borderW = Math.max(0.65, Math.min(2.2, mapDrawW * 0.0012));

    // 3) Draw Regions as 100% crisp vector polygons + vector hatches with Multiply blend mode
    for (const reg of state.regions) {
      const l = includedMap.get(reg.layerId);
      if (!l || !reg.points || reg.points.length < 3) continue;
      const pts = reg.points.map(worldToOut);
      const rgb = hexToRgb01(l.color);
      const pat = reg.pattern || l.pattern || "solid";

      const pathOps = [PL.moveTo(pts[0].x, pts[0].y)];
      for (let i = 1; i < pts.length; i++) pathOps.push(PL.lineTo(pts[i].x, pts[i].y));
      pathOps.push(PL.closePath());

      if (pat === "solid") {
        page.pushOperators(
          PL.pushGraphicsState(),
          PL.setGraphicsState(getGs("Multiply", l.opacity, 1)),
          PL.setFillingRgbColor(rgb.r, rgb.g, rgb.b),
          ...pathOps,
          PL.fill(),
          PL.popGraphicsState()
        );
      } else if (pat !== "none") {
        // Light multiply tint + clipped vector hatch lines/dots
        const tintOpac = Math.min(0.22, l.opacity * 0.4);
        page.pushOperators(
          PL.pushGraphicsState(),
          PL.setGraphicsState(getGs("Multiply", tintOpac, 1)),
          PL.setFillingRgbColor(rgb.r, rgb.g, rgb.b),
          ...pathOps,
          PL.fill(),
          PL.popGraphicsState()
        );

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        const bw = Math.max(1, maxX - minX);
        const bh = Math.max(1, maxY - minY);
        const baseStep = Math.max(4.5, Math.min(11, mapDrawW * 0.0075));
        const hatchOpac = Math.min(1, l.opacity + 0.45);
        const hOps = [
          PL.pushGraphicsState(),
          ...pathOps,
          PL.clip(),
          PL.endPath(),
          PL.setGraphicsState(getGs("Multiply", hatchOpac, hatchOpac)),
          PL.setStrokingRgbColor(rgb.r, rgb.g, rgb.b)
        ];

        if (pat === "dots") {
          const step = Math.max(baseStep, Math.sqrt((bw * bh) / 900));
          hOps.push(PL.setLineCap(1), PL.setLineWidth(Math.max(1.2, step * 0.28)));
          for (let y = minY + step * 0.5; y <= maxY; y += step) {
            for (let x = minX + step * 0.5; x <= maxX; x += step) {
              hOps.push(PL.moveTo(x, y), PL.lineTo(x + 0.05, y));
            }
          }
          hOps.push(PL.stroke());
        } else {
          const span = bw + bh;
          const step = Math.max(baseStep, span / 320);
          hOps.push(PL.setLineWidth(Math.max(0.8, step * 0.22)));
          if (pat === "hatch45" || pat === "cross") {
            for (let x = minX - bh; x <= maxX; x += step) {
              hOps.push(PL.moveTo(x, minY), PL.lineTo(x + bh, maxY));
            }
          }
          if (pat === "hatch135" || pat === "cross") {
            for (let x = minX - bh; x <= maxX; x += step) {
              hOps.push(PL.moveTo(x, maxY), PL.lineTo(x + bh, minY));
            }
          }
          hOps.push(PL.stroke());
        }
        hOps.push(PL.popGraphicsState());
        page.pushOperators(...hOps);
      }

      // Crisp vector border
      page.pushOperators(
        PL.pushGraphicsState(),
        PL.setStrokingRgbColor(rgb.r, rgb.g, rgb.b),
        PL.setLineWidth(borderW),
        PL.setLineJoin(1),
        ...pathOps,
        PL.stroke(),
        PL.popGraphicsState()
      );
    }

    // 4) Draw Freehand Inks as 100% crisp vector strokes
    for (const ink of state.inks) {
      const l = includedMap.get(ink.layerId);
      if (!l || !ink.points || ink.points.length < 2) continue;
      const rgb = hexToRgb01(ink.color || l.color);
      const inkOpac = Math.min(1, l.opacity + 0.45);
      const pts = ink.points.map(worldToOut);
      const baseW = Math.max(0.8, (ink.width || 6) * scale);

      if (state.spen.pressureSmooth && ink.points.some((p) => p.p && Math.abs(p.p - 0.5) > 0.05)) {
        const iOps = [
          PL.pushGraphicsState(),
          PL.setGraphicsState(getGs("Normal", inkOpac, inkOpac)),
          PL.setStrokingRgbColor(rgb.r, rgb.g, rgb.b),
          PL.setLineCap(1),
          PL.setLineJoin(1)
        ];
        for (let i = 0; i < pts.length - 1; i++) {
          const pr = ((ink.points[i].p || 0.5) + (ink.points[i + 1].p || 0.5)) * 0.5;
          iOps.push(
            PL.setLineWidth(Math.max(0.6, baseW * (0.4 + pr * 1.4))),
            PL.moveTo(pts[i].x, pts[i].y),
            PL.lineTo(pts[i + 1].x, pts[i + 1].y),
            PL.stroke()
          );
        }
        iOps.push(PL.popGraphicsState());
        page.pushOperators(...iOps);
      } else {
        const iOps = [
          PL.pushGraphicsState(),
          PL.setGraphicsState(getGs("Normal", inkOpac, inkOpac)),
          PL.setStrokingRgbColor(rgb.r, rgb.g, rgb.b),
          PL.setLineCap(1),
          PL.setLineJoin(1),
          PL.setLineWidth(baseW),
          PL.moveTo(pts[0].x, pts[0].y)
        ];
        for (let i = 1; i < pts.length; i++) iOps.push(PL.lineTo(pts[i].x, pts[i].y));
        iOps.push(PL.stroke(), PL.popGraphicsState());
        page.pushOperators(...iOps);
      }
    }

    // 5) Optional Region Labels (crisp 3x HiDPI PNG badges for full Vietnamese support)
    const uiScale = Math.max(0.65, Math.min(2.6, mapDrawW / 1100));
    if (o.showLabels) {
      for (const reg of state.regions) {
        const l = includedMap.get(reg.layerId);
        if (!l || !reg.points || reg.points.length < 3) continue;
        const cWorld = polyCentroid(reg.points);
        if (cWorld.x < crop.x || cWorld.x > crop.x + crop.w || cWorld.y < crop.y || cWorld.y > crop.y + crop.h) continue;
        const cOut = worldToOut(cWorld);
        const area = worldAreaToM2(polyAreaWorld(reg.points));
        const badge = renderTextBadgePng(reg.name + " · " + area.toFixed(1) + " m²", l.color, "rgba(15,23,42,0.88)");
        const img = await outDoc.embedPng(badge.pngBytes);
        const bw = badge.cssW * uiScale;
        const bh = badge.cssH * uiScale;
        page.drawImage(img, { x: cOut.x - bw * 0.5, y: cOut.y - bh * 0.5, width: bw, height: bh });
      }
    }

    // 6) Text Pins (crisp 3x HiDPI PNG badges + vector dot)
    for (const pin of state.pins) {
      const l = includedMap.get(pin.layerId);
      if (!l) continue;
      if (pin.x < crop.x || pin.x > crop.x + crop.w || pin.y < crop.y || pin.y > crop.y + crop.h) continue;
      const pOut = worldToOut(pin);
      const badge = renderTextBadgePng(String(pin.text || ""), l.color, "rgba(15,23,42,0.92)", pin.fontSize);
      const img = await outDoc.embedPng(badge.pngBytes);
      const bw = badge.cssW * uiScale;
      const bh = badge.cssH * uiScale;
      page.drawImage(img, { x: pOut.x, y: pOut.y, width: bw, height: bh });
      const rgb = hexToRgb01(l.color);
      page.pushOperators(
        PL.pushGraphicsState(),
        PL.setStrokingRgbColor(rgb.r, rgb.g, rgb.b),
        PL.setLineCap(1),
        PL.setLineWidth(Math.max(4, 5 * uiScale)),
        PL.moveTo(pOut.x, pOut.y),
        PL.lineTo(pOut.x + 0.05, pOut.y),
        PL.stroke(),
        PL.popGraphicsState()
      );
    }

    // Pop mapRect clip
    page.pushOperators(PL.popGraphicsState());
  }

  async function buildDrawVectorPdfBytes(opts) {
    const srcBuf = await getActivePdfArrayBuffer();
    if (!srcBuf || !pdfPage) return null;
    const okLib = await ensurePdfLib();
    if (!okLib) return null;

    const PL = window.PDFLib;
    const rawCrop = getDrawExportCropBox(opts.cropMode || "full");
    const cx = Math.max(0, Math.min(state.worldW - 10, rawCrop.x || 0));
    const cy = Math.max(0, Math.min(state.worldH - 10, rawCrop.y || 0));
    const cw = Math.max(10, Math.min(state.worldW - cx, rawCrop.w || state.worldW));
    const ch = Math.max(10, Math.min(state.worldH - cy, rawCrop.h || state.worldH));
    const crop = { x: cx, y: cy, w: cw, h: ch };

    const includedLayers = (opts.layersMode === "all")
      ? state.layers.slice()
      : state.layers.filter((l) => l.visible);
    const legendLayers = includedLayers.filter((l) => {
      const st = layerStats(l.id);
      const n = l.note || {};
      const hasInk = state.inks.some((k) => k.layerId === l.id);
      const hasPin = state.pins.some((p) => p.layerId === l.id);
      return st.count > 0 || hasInk || hasPin || !!(n.itemName || n.team || n.detail);
    });

    const srcDoc = await PL.PDFDocument.load(srcBuf.slice(0), { ignoreEncryption: true });
    const origPage = srcDoc.getPages()[0];
    if (!origPage) return null;

    const outDoc = await PL.PDFDocument.create();
    const vp1 = pdfPage.getViewport({ scale: 1.0 });
    const vb = vp1.viewBox || [0, 0, state.worldW, state.worldH];
    const embPage = await outDoc.embedPage(origPage, {
      left: vb[0],
      bottom: vb[1],
      right: vb[2],
      top: vb[3]
    });

    // Compute exact page geometry (keep full original CAD size in 'auto' mode for 1:1 native sharpness)
    const paper = opts.paper || "auto";
    let pageW, pageH, mapX, mapY, mapDrawW, mapDrawH, headerH = 0, legendH = 0;
    const legendCols = 2;
    const legendRows = legendLayers.length > 0 ? Math.ceil(legendLayers.length / legendCols) : 0;

    if (paper === "auto") {
      // Preserve native CAD scale (clamped within PDF 1.4 14400pt spec limit)
      const capScale = Math.min(1, 13000 / Math.max(crop.w, crop.h));
      const minScale = Math.max(capScale, Math.min(1, 841.89 / Math.max(crop.w, crop.h)));
      mapDrawW = crop.w * minScale;
      mapDrawH = crop.h * minScale;
      headerH = opts.includeLegend ? Math.max(28, Math.round(mapDrawW * 0.032)) : 0;
      const rowH = Math.max(18, Math.round(mapDrawW * 0.022));
      legendH = (opts.includeLegend && legendRows > 0) ? Math.round(legendRows * rowH + rowH * 0.7) : 0;
      pageW = mapDrawW;
      pageH = headerH + mapDrawH + legendH;
      mapX = 0;
      mapY = legendH;
    } else {
      const pg = getPdfPageSizePt(paper, crop.w, crop.h);
      pageW = pg.w;
      pageH = pg.h;
      const m = pg.margin || 16;
      headerH = opts.includeLegend ? Math.max(24, Math.round(pageW * 0.032)) : 0;
      const rowH = Math.max(14, Math.round(pageW * 0.02));
      legendH = (opts.includeLegend && legendRows > 0) ? Math.min(pageH * 0.24, Math.round(legendRows * rowH + rowH * 0.7)) : 0;
      const availW = Math.max(40, pageW - m * 2);
      const availH = Math.max(40, pageH - headerH - legendH - m * 2);
      const fitS = Math.min(availW / crop.w, availH / crop.h);
      mapDrawW = crop.w * fitS;
      mapDrawH = crop.h * fitS;
      mapX = (pageW - mapDrawW) * 0.5;
      mapY = legendH + m + (availH - mapDrawH) * 0.5;
    }

    const page = outDoc.addPage([pageW, pageH]);
    await drawVectorPageContent(outDoc, page, embPage, vp1, crop, { mapX, mapY, mapDrawW, mapDrawH }, includedLayers, opts);

    // Crisp HiDPI PNG strips ONLY for Vietnamese header & legend (0 impact on CAD vector sharpness)
    const stripPxW = Math.min(3000, Math.max(1400, Math.round(pageW * 2.5)));
    if (headerH > 0) {
      const hBytes = renderHeaderStripPngBytes(stripPxW, Math.round(headerH * stripPxW / pageW), includedLayers);
      const hImg = await outDoc.embedPng(hBytes);
      page.drawImage(hImg, { x: 0, y: pageH - headerH, width: pageW, height: headerH });
    }
    if (legendH > 0) {
      const rowPxH = Math.round((legendH * stripPxW / pageW) / (legendRows + 0.7));
      const lBytes = renderCompositeLegendStripPngBytes(stripPxW, legendLayers, legendCols, Math.max(24, rowPxH));
      const lImg = await outDoc.embedPng(lBytes);
      page.drawImage(lImg, { x: 0, y: 0, width: pageW, height: legendH });
    }

    return await outDoc.save();
  }

  async function buildSplitVectorPdfBytes(opac, incLeg) {
    const srcBuf = await getActivePdfArrayBuffer();
    if (!srcBuf || !pdfPage) return null;
    const okLib = await ensurePdfLib();
    if (!okLib) return null;

    const PL = window.PDFLib;
    const rawCrop = getExportCropBox();
    const cx = Math.max(0, Math.min(state.worldW - 10, rawCrop.x || 0));
    const cy = Math.max(0, Math.min(state.worldH - 10, rawCrop.y || 0));
    const cw = Math.max(10, Math.min(state.worldW - cx, rawCrop.w || state.worldW));
    const ch = Math.max(10, Math.min(state.worldH - cy, rawCrop.h || state.worldH));
    const crop = { x: cx, y: cy, w: cw, h: ch };

    const srcDoc = await PL.PDFDocument.load(srcBuf.slice(0), { ignoreEncryption: true });
    const origPage = srcDoc.getPages()[0];
    if (!origPage) return null;

    const outDoc = await PL.PDFDocument.create();
    const vp1 = pdfPage.getViewport({ scale: 1.0 });
    const vb = vp1.viewBox || [0, 0, state.worldW, state.worldH];
    // Embed original CAD page ONCE and reuse across all separated pages!
    const embPage = await outDoc.embedPage(origPage, {
      left: vb[0],
      bottom: vb[1],
      right: vb[2],
      top: vb[3]
    });

    const capScale = Math.min(1, 13000 / Math.max(crop.w, crop.h));
    const mapDrawW = crop.w * capScale;
    const mapDrawH = crop.h * capScale;
    const stripPxW = Math.min(2800, Math.max(1400, Math.round(mapDrawW * 2)));

    const cards = [{ name: "Nền gốc", layer: null }].concat(state.layers.map((l) => ({ name: l.name, layer: l })));
    for (const c of cards) {
      const legendH = (incLeg && c.layer) ? Math.max(48, Math.round(mapDrawW * 0.068)) : 0;
      const page = outDoc.addPage([mapDrawW, mapDrawH + legendH]);
      await drawVectorPageContent(
        outDoc, page, embPage, vp1, crop,
        { mapX: 0, mapY: legendH, mapDrawW, mapDrawH },
        c.layer ? [c.layer] : [],
        { pdfOpacityPct: c.layer ? opac : 100, showLabels: false }
      );
      if (legendH > 0) {
        const lBytes = renderSingleLayerLegendStripPngBytes(stripPxW, Math.round(legendH * stripPxW / mapDrawW), c.layer);
        const lImg = await outDoc.embedPng(lBytes);
        page.drawImage(lImg, { x: 0, y: 0, width: mapDrawW, height: legendH });
      }
    }
    return await outDoc.save();
  }

  async function buildDrawPdfBytes(customOpts) {
    const opts = Object.assign(getDrawExportOptions(), customOpts || {});
    const quality = opts.quality || "vector";

    // Tier 1: True 100% Vector PDF (preserves exact original CAD sharpness at infinite zoom)
    if (quality === "vector" && opts.lightPaper !== false && pdfPage) {
      try {
        const vecBytes = await buildDrawVectorPdfBytes(opts);
        if (vecBytes && vecBytes.length > 0) {
          return { bytes: vecBytes, mode: "vector" };
        }
      } catch (vecErr) {
        try { console.warn("Vector PDF fallback to HD raster:", vecErr); } catch (_) {}
      }
    }

    // Tier 2: Ultra-HD / Standard Raster PDF fallback (works offline, on Dark CAD, and on fallback grid)
    const rawCrop = getDrawExportCropBox(opts.cropMode || "full");
    const aspect = (rawCrop.h || state.worldH) / Math.max(1, rawCrop.w || state.worldW);
    const desiredW = opts.targetW || (quality === "standard" ? 2400 : 4096);
    const safeW = computeSafeTargetW(desiredW, aspect);
    const jpegQ = (quality === "standard") ? 0.92 : 0.96;

    const off = document.createElement("canvas");
    await renderCompositeToCanvas(off, Object.assign({}, opts, { targetW: safeW, highResPdf: true }));
    const jpgUrl = off.toDataURL("image/jpeg", jpegQ);
    const jpegBytes = dataUrlToUint8Array(jpgUrl);
    const pgSize = getPdfPageSizePt(opts.paper || "auto", off.width, off.height);
    const bytes = buildPdfFromJpegPages([{
      jpegBytes,
      pxW: off.width,
      pxH: off.height,
      pageWpt: pgSize.w,
      pageHpt: pgSize.h,
      margin: pgSize.margin
    }]);
    return { bytes, mode: quality === "standard" ? "standard" : "hd", pxW: off.width, pxH: off.height };
  }

  async function exportDrawPdf() {
    setExportBusy(true);
    const opts = getDrawExportOptions();
    showToast(opts.quality === "vector" ? "Đang xuất PDF Vector gốc 100% siêu nét..." : "Đang dựng file PDF độ phân giải cao...", 5000);
    try {
      const result = await buildDrawPdfBytes(opts);
      const pdfBytes = result.bytes || result;
      const baseName = state.pdfName ? sanitizeFilename(state.pdfName.replace(/\.pdf$/i, "")) : "horizon_ban_ve";
      const fileName = baseName + "_ve_" + new Date().toISOString().slice(0, 10) + ".pdf";
      const res = downloadPdfBytes(pdfBytes, fileName);
      if (res) {
        closeModal("modalExportDraw");
        const tag = result.mode === "vector" ? " (Vector gốc 100%)" : (" (" + (result.pxW || 2400) + "px)");
        showToast(res === "ios_modal"
          ? ("File PDF" + tag + " đã sẵn sàng — chọn Lưu vào Tệp / Gửi Zalo")
          : ("Đã xuất PDF" + tag + ": " + fileName), 3800);
      }
    } catch (err) {
      showToast("Lỗi xuất PDF: " + (err && err.message ? err.message : "không xác định"), 4500);
    } finally {
      setExportBusy(false);
    }
  }

  async function exportDrawCompositePng() {
    setExportBusy(true);
    showToast("Đang tạo ảnh PNG siêu nét...", 3500);
    try {
      const opts = getDrawExportOptions();
      const rawCrop = getDrawExportCropBox(opts.cropMode || "full");
      const safeW = computeSafeTargetW(opts.quality === "standard" ? 2400 : 3600, (rawCrop.h || state.worldH) / Math.max(1, rawCrop.w || state.worldW));
      const off = document.createElement("canvas");
      await renderCompositeToCanvas(off, Object.assign({}, opts, { targetW: safeW, highResPdf: true }));
      const baseName = state.pdfName ? sanitizeFilename(state.pdfName.replace(/\.pdf$/i, "")) : "horizon_ban_ve";
      const res = downloadCanvasPng(off, baseName + "_tong_hop_" + new Date().toISOString().slice(0, 10) + ".png");
      if (res) {
        closeModal("modalExportDraw");
        showToast(res === "ios_modal" ? "Ảnh PNG đã sẵn sàng — chọn Lưu vào Tệp / Gửi Zalo" : ("Đã tải ảnh PNG (" + off.width + "×" + off.height + ")"), 3200);
      }
    } catch (err) {
      showToast("Lỗi xuất PNG: " + (err && err.message ? err.message : "không xác định"), 4000);
    } finally {
      setExportBusy(false);
    }
  }

  async function printDrawSheetNow() {
    setExportBusy(true);
    showToast("Đang chuẩn bị bản in sắc nét...", 3500);
    try {
      const opts = getDrawExportOptions();
      const rawCrop = getDrawExportCropBox(opts.cropMode || "full");
      const safeW = computeSafeTargetW(3200, (rawCrop.h || state.worldH) / Math.max(1, rawCrop.w || state.worldW));
      const off = document.createElement("canvas");
      await renderCompositeToCanvas(off, Object.assign({}, opts, { targetW: safeW, highResPdf: true }));
      const dataUrl = off.toDataURL("image/jpeg", 0.96);
      const img = $("printSheetImg");
      await new Promise((resolve) => {
        img.onload = resolve;
        img.onerror = resolve;
        img.src = dataUrl;
        if (img.complete && img.naturalWidth > 0) resolve();
      });
      if (img.decode) { try { await img.decode(); } catch (_) {} }
      closeModal("modalExportDraw");
      document.body.classList.add("printing-draw");
      setTimeout(() => { window.print(); }, 60);
    } catch (err) {
      document.body.classList.remove("printing-draw");
      showToast("Lỗi chuẩn bị in: " + (err && err.message ? err.message : "không xác định"), 4000);
    } finally {
      setExportBusy(false);
    }
  }

  async function exportSplitMultiPagePdf() {
    const btn = $("btnSplitExportPdf");
    if (btn) btn.disabled = true;
    showToast("Đang tạo PDF nhiều trang siêu nét cho từng lớp màu...", 5000);
    try {
      const opac = parseInt($("splitPdfOpacity").value, 10);
      const incLeg = $("splitIncludeLegend").checked;
      const cardsCount = state.layers.length + 1;
      let pdfBytes = null;
      let usedVector = false;

      if (pdfPage) {
        try {
          pdfBytes = await buildSplitVectorPdfBytes(opac, incLeg);
          if (pdfBytes && pdfBytes.length > 0) usedVector = true;
        } catch (vecErr) {
          try { console.warn("Split vector PDF fallback:", vecErr); } catch (_) {}
        }
      }

      if (!pdfBytes) {
        const cards = [{ name: "Nền gốc", layer: null }].concat(state.layers.map((l) => ({ name: l.name, layer: l })));
        const pages = [];
        const off = document.createElement("canvas");
        for (const c of cards) {
          await renderLayerHighResToCanvas(off, c.layer, c.layer ? opac : 100, incLeg, 3000);
          const jpgUrl = off.toDataURL("image/jpeg", 0.95);
          const jpegBytes = dataUrlToUint8Array(jpgUrl);
          const pgSize = getPdfPageSizePt("auto", off.width, off.height);
          pages.push({
            jpegBytes,
            pxW: off.width,
            pxH: off.height,
            pageWpt: pgSize.w,
            pageHpt: pgSize.h,
            margin: pgSize.margin
          });
        }
        pdfBytes = buildPdfFromJpegPages(pages);
      }

      const baseName = state.pdfName ? sanitizeFilename(state.pdfName.replace(/\.pdf$/i, "")) : "horizon_tach_lop";
      const fileName = baseName + "_tach_lop_" + new Date().toISOString().slice(0, 10) + ".pdf";
      const res = downloadPdfBytes(pdfBytes, fileName);
      if (res) {
        const tag = usedVector ? " (Vector gốc 100%)" : " (HD)";
        showToast(res === "ios_modal"
          ? ("PDF " + cardsCount + " trang" + tag + " đã sẵn sàng — chọn Lưu vào Tệp / Gửi Zalo")
          : ("Đã xuất PDF " + cardsCount + " trang" + tag + ": " + fileName), 3800);
      }
    } catch (err) {
      showToast("Lỗi xuất PDF tách lớp: " + (err && err.message ? err.message : "không xác định"), 4500);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function renderSplitView() {
    const nonce = ++splitRenderNonce;
    const grid = $("splitGrid");
    const opac = parseInt($("splitPdfOpacity").value, 10);
    const incLeg = $("splitIncludeLegend").checked;
    $("splitPdfOpacityVal").textContent = opac + "%";

    const cards = [{ id: "__base__", name: "Bản nền PDF gốc", color: "#64748b", layer: null }]
      .concat(state.layers.map((l) => ({ id: l.id, name: "Lớp " + l.name, color: l.color, layer: l })));

    grid.innerHTML = cards.map((c) => {
      const st = c.layer ? layerStats(c.layer.id) : null;
      const n = c.layer ? (c.layer.note || {}) : null;
      return '<div class="split-card">' +
        '<div class="split-card-head">' +
          '<strong><span class="swatch-dot" style="background:' + escapeHtml(c.color) + ';"></span>' + escapeHtml(c.name) + '</strong>' +
          '<span style="font-size:11px;color:#38bdf8;">' + (st ? st.totalM2.toFixed(1) + " m²" : "100%") + '</span>' +
        '</div>' +
        '<div class="split-preview-wrap"><canvas data-split-cid="' + escapeHtml(c.id) + '"></canvas></div>' +
        '<div class="split-card-body">' +
          (n ? '<div>' + escapeHtml(n.itemName || "Chưa có tên hạng mục") + (n.team ? " · " + escapeHtml(n.team) : "") + '</div>' : '<div>Chỉ hiển thị nền vector gốc</div>') +
          '<div class="split-card-actions">' +
            (c.layer ? '<button type="button" data-split-edit="' + escapeHtml(c.layer.id) + '">✏️ Sửa lớp</button>' : '') +
            '<button type="button" class="btn-primary" data-split-dl="' + escapeHtml(c.id) + '">⬇️ Tải PNG</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join("");

    // Render previews
    setTimeout(() => {
      if (nonce !== splitRenderNonce) return;
      const cvMap = new Map();
      grid.querySelectorAll("canvas[data-split-cid]").forEach((cv) => cvMap.set(cv.dataset.splitCid, cv));
      for (const c of cards) {
        const cv = cvMap.get(c.id);
        if (cv) renderLayerToCanvas(cv, c.layer, c.layer ? opac : 100, incLeg, 640);
      }
    }, 20);

    grid.querySelectorAll("[data-split-edit]").forEach((b) => {
      b.addEventListener("click", () => {
        const lid = b.dataset.splitEdit;
        state.layers.forEach((l) => { l.visible = (l.id === lid); });
        state.activeLayerId = lid;
        switchTab("draw");
        renderAll();
        markDirty(true);
        showToast("Đang sửa riêng lớp " + getLayer(lid).name + " — bấm '👁️ Hiện hết' ở thanh màu để bật lại các màu khác", 3800);
      });
    });
    grid.querySelectorAll("[data-split-dl]").forEach((b) => {
      b.addEventListener("click", async () => {
        const card = cards.find((x) => x.id === b.dataset.splitDl);
        if (!card) return;
        b.disabled = true;
        try {
          const off = document.createElement("canvas");
          await renderLayerHighResToCanvas(off, card.layer, card.layer ? opac : 100, incLeg, 2800);
          downloadCanvasPng(off, "horizon_" + sanitizeFilename(card.name) + ".png");
        } finally {
          b.disabled = false;
        }
      });
    });
  }

  function switchTab(tab) {
    closeInlineNoteEditor();
    const valid = (tab === "split" || tab === "qc" || tab === "progress" || tab === "labor") ? tab : "draw";
    currentTab = valid;
    const isDraw = valid === "draw";
    const isSplit = valid === "split";
    const isQc = valid === "qc";
    const isProgress = valid === "progress";
    const isLabor = valid === "labor";

    $("viewSplit").classList.toggle("is-open", isSplit);
    if ($("viewProgress")) $("viewProgress").classList.toggle("is-open", isProgress);
    if ($("viewLabor")) $("viewLabor").classList.toggle("is-open", isLabor);

    $("btnTabDraw").classList.toggle("btn-primary", isDraw);
    $("btnTabSplit").classList.toggle("btn-primary", isSplit);
    if ($("btnTabQc")) $("btnTabQc").classList.toggle("btn-primary", isQc);
    if ($("btnTabProgress")) $("btnTabProgress").classList.toggle("btn-primary", isProgress);
    if ($("btnTabLabor")) $("btnTabLabor").classList.toggle("btn-primary", isLabor);

    const dock = $("bottomDock");
    if (dock) dock.style.display = (isProgress || isLabor) ? "none" : "";

    if (isQc) {
      // Ensure 7 QC layers exist when entering Nghiệm thu tab
      if (!state.layers.some(isQcLayer) && typeof ensureQcInspectionLayers === "function") {
        ensureQcInspectionLayers(true);
      }
      const curLay = getLayer(state.activeLayerId);
      if (!curLay || !isQcLayer(curLay)) {
        const firstQc = state.layers.find(isQcLayer);
        if (firstQc) state.activeLayerId = firstQc.id;
      }
    } else if (isDraw) {
      const curLay = getLayer(state.activeLayerId);
      if (curLay && isQcLayer(curLay)) {
        const firstDraw = state.layers.find((l) => !isQcLayer(l));
        if (firstDraw) state.activeLayerId = firstDraw.id;
      }
    }

    updateToolRowForTab();
    renderColorRow();
    if (isSplit) renderSplitView();
    if (isProgress) renderProgressView();
    if (isLabor) renderLaborView();
  }

  // =========================================================================
  // 9B. CONSTRUCTION PROGRESS TRACKING & DAILY LABOR EFFICIENCY (v2.0.11)
  // =========================================================================
  const PROGRESS_STATUSES = ["Đang chờ", "Đang làm", "Chờ nghiệm thu", "Đã hoàn thành", "Tạm dừng"];
  const PROGRESS_STATUS_ORDER = {
    "Đang làm": 0,
    "Chờ nghiệm thu": 1,
    "Đang chờ": 2,
    "Tạm dừng": 3,
    "Đã hoàn thành": 4
  };

  function todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function shiftIsoDate(iso, deltaDays) {
    const base = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T12:00:00") : new Date();
    base.setDate(base.getDate() + deltaDays);
    const y = base.getFullYear();
    const m = String(base.getMonth() + 1).padStart(2, "0");
    const day = String(base.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function formatViDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "—";
    const p = iso.split("-");
    return p[2] + "/" + p[1] + "/" + p[0];
  }

  function formatNum(val, maxDec = 2) {
    const n = Number(val);
    if (!isFinite(n)) return "0";
    return n.toLocaleString("vi-VN", { maximumFractionDigits: maxDec });
  }

  function formatVnd(val) {
    const n = Math.round(Number(val) || 0);
    return n.toLocaleString("vi-VN") + " đ";
  }

  function normalizeProgressStatus(raw) {
    const s = String(raw || "").trim();
    if (s === "Hoàn thành" || s === "Đã hoàn thành") return "Đã hoàn thành";
    if (s === "Đang làm") return "Đang làm";
    if (s === "Chờ nghiệm thu") return "Chờ nghiệm thu";
    if (s === "Tạm dừng") return "Tạm dừng";
    return "Đang chờ";
  }

  function statusMeta(st) {
    const norm = normalizeProgressStatus(st);
    if (norm === "Đang làm") return { label: "🔨 Đang làm", cls: "st-doing", border: "#38bdf8" };
    if (norm === "Chờ nghiệm thu") return { label: "🔍 Chờ nghiệm thu", cls: "st-inspect", border: "#a855f7" };
    if (norm === "Đã hoàn thành") return { label: "✅ Đã hoàn thành", cls: "st-done", border: "#22c55e" };
    if (norm === "Tạm dừng") return { label: "⏸️ Tạm dừng", cls: "st-paused", border: "#ef4444" };
    return { label: "⏳ Đang chờ", cls: "st-waiting", border: "#64748b" };
  }

  function csvEscape(val) {
    const s = String(val === undefined || val === null ? "" : val);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function downloadCsvText(csvText, filename) {
    try {
      const bomText = "\uFEFF" + csvText;
      if (isIosDevice()) {
        const bytes = new TextEncoder().encode(bomText);
        openFileReadyModal(bytes, "text/csv;charset=utf-8", filename);
        return;
      }
      const blob = new Blob([bomText], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      triggerAnchorDownload(url, filename);
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
      showToast("Đã xuất file " + filename);
    } catch (_) {
      showToast("Không xuất được file CSV");
    }
  }

  function syncLayersToProgressTasks(silent) {
    if (!Array.isArray(state.progressTasks)) state.progressTasks = [];
    let added = 0;
    let updated = 0;
    for (const l of state.layers) {
      const st = layerStats(l.id);
      const n = l.note || {};
      const hasInfo = st.count > 0 || (n.itemName && n.itemName.trim()) || (n.detail && n.detail.trim());
      if (!hasInfo) continue;
      const existing = state.progressTasks.find((t) => t.layerId === l.id);
      const measuredM2 = Number(st.totalM2.toFixed(2));
      if (existing) {
        if (measuredM2 > 0 && existing.unit === "m²") {
          existing.planQty = measuredM2;
          if (existing.status === "Đã hoàn thành") existing.doneQty = measuredM2;
          updated++;
        }
        if (!existing.team && n.team) existing.team = n.team;
        if (!existing.zone && n.elevation) existing.zone = "CĐ: " + n.elevation;
        existing.updatedAt = Date.now();
      } else {
        const normSt = normalizeProgressStatus(n.status);
        const pct = normSt === "Đã hoàn thành" ? 100 : Math.max(0, Math.min(100, Number(n.progress) || 0));
        state.progressTasks.push({
          id: "pt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
          name: (n.itemName && n.itemName.trim()) ? n.itemName.trim() : ("Phân khu lớp " + l.name),
          zone: n.elevation ? ("CĐ: " + n.elevation) : (st.count + " vùng bản vẽ"),
          layerId: l.id,
          team: n.team || "",
          status: normSt,
          progress: pct,
          planQty: measuredM2,
          doneQty: measuredM2 > 0 ? Number(((measuredM2 * pct) / 100).toFixed(2)) : 0,
          unit: "m²",
          startDate: todayIsoDate(),
          dueDate: "",
          note: n.detail || "",
          updatedAt: Date.now()
        });
        added++;
      }
    }
    if (added > 0 || updated > 0) {
      markDirty(true);
      if (currentTab === "progress") renderProgressView();
      if (!silent) showToast("Đã đồng bộ bản vẽ: +" + added + " mới, " + updated + " cập nhật m²");
    } else if (!silent) {
      showToast("Chưa có lớp màu nào có vùng vẽ hoặc ghi chú để đồng bộ");
    }
    return { added, updated };
  }

  function getProgressSummary() {
    const tasks = Array.isArray(state.progressTasks) ? state.progressTasks : [];
    const counts = { total: tasks.length, doing: 0, waiting: 0, inspect: 0, done: 0, paused: 0, overdue: 0 };
    const today = todayIsoDate();
    let pctSum = 0;
    for (const t of tasks) {
      const st = normalizeProgressStatus(t.status);
      if (st === "Đang làm") counts.doing++;
      else if (st === "Chờ nghiệm thu") counts.inspect++;
      else if (st === "Đã hoàn thành") counts.done++;
      else if (st === "Tạm dừng") counts.paused++;
      else counts.waiting++;
      pctSum += Math.max(0, Math.min(100, Number(t.progress) || 0));
      if (t.dueDate && t.dueDate < today && st !== "Đã hoàn thành") counts.overdue++;
    }
    counts.avgProgress = tasks.length > 0 ? Math.round(pctSum / tasks.length) : 0;
    return counts;
  }

  function syncTaskBackToLayer(task) {
    if (!task || !task.layerId) return;
    const l = getLayer(task.layerId);
    if (!l) return;
    if (!l.note) l.note = { itemName: "", team: "", elevation: "", status: "Chưa làm", progress: 0, detail: "" };
    l.note.status = task.status === "Đã hoàn thành" ? "Hoàn thành" : (task.status === "Đang chờ" ? "Chưa làm" : task.status);
    l.note.progress = Math.max(0, Math.min(100, Math.round(Number(task.progress) || 0)));
    if (task.team) l.note.team = task.team;
    if (task.name) l.note.itemName = task.name;
    renderLegend();
  }

  // Preset 15 Ncons-only work items (v2.0.16): BB 30/12 + remaining formwork stripping for Khu 1-3 & 2-3, linked to crew color layers
  const HORIZON_BB3012_TASKS = [
    { id: "hz_nc_01", layerId: "red", name: "Vách W250 bể sâu (X1–X4): Khoan cấy thép, lắp dựng thép & đổ bê tông", zone: "Bể sâu · Trục X1–X4", team: "Ncons · Tổ kết cấu/thép", status: "Đang làm", progress: 30, planQty: 1, doneQty: 0.3, unit: "cấu kiện", estManDays: 12, startDate: "2026-12-31", dueDate: "2027-01-01", note: "Mục 1.1 BB 30/12 — KHẨN: Hạn chót hết ngày 01/01/2027 (phần Ncons)" },
    { id: "hz_nc_02", layerId: "purple", name: "Bể ① (Khu 1–3): Tháo dỡ cốp pha phần còn lại + cắt ty, vệ sinh bàn giao Phú Xuân", zone: "Khu 1–3 · Bể ①", team: "Tổ màu Tím (Ncons)", status: "Đang làm", progress: 55, planQty: 1, doneQty: 0.55, unit: "bộ", estManDays: 16, startDate: "2026-12-28", dueDate: "2026-12-29", note: "Mới tháo CP 1 phần — chốt tháo CP còn lại + vệ sinh, nghiệm thu bàn giao gấp" },
    { id: "hz_nc_03", layerId: "yellow", name: "Bể ② (Khu 2–3): Tháo dỡ cốp pha phần còn lại + cắt ty, vệ sinh bàn giao Phú Xuân", zone: "Khu 2–3 · Bể ②", team: "Tổ màu Vàng (Ncons)", status: "Đang làm", progress: 50, planQty: 1, doneQty: 0.5, unit: "bộ", estManDays: 18, startDate: "2026-12-29", dueDate: "2026-12-31", note: "Mới tháo CP 1 phần — chốt tháo CP còn lại + vệ sinh, nghiệm thu bàn giao gấp" },
    { id: "hz_nc_04", layerId: "green", name: "Bể ③ (Khu 1–3 / 2–3): Tháo dỡ cốp pha phần còn lại + nắn thép, defect BT, vệ sinh", zone: "Khu 1–3 / 2–3 · Bể ③", team: "Tổ màu Xanh lá (Ncons)", status: "Đang làm", progress: 35, planQty: 1, doneQty: 0.35, unit: "bộ", estManDays: 22, startDate: "2027-01-01", dueDate: "2027-01-03", note: "Mới tháo CP 1 phần — hoàn thành tháo CP + vệ sinh bàn giao hết 03/01/2027" },
    { id: "hz_nc_05", layerId: "orange", name: "Bể ④: Hoàn thiện, tháo dỡ CP (nếu còn), vệ sinh bàn giao mặt bằng", zone: "Móng tổng thể · Bể ④", team: "Tổ màu Cam (Ncons)", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 20, startDate: "2027-01-02", dueDate: "2027-01-10", note: "Ghi chú BV 28/12 — Hạn chót Ncons bàn giao hết 10/01/2027" },
    { id: "hz_nc_06", layerId: "blue", name: "Bể ⑤: Đợi nén KQ bê tông → tháo cốp pha, cắt ty, vệ sinh bàn giao", zone: "Móng tổng thể · Bể ⑤", team: "Tổ màu Xanh dương (Ncons)", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 18, startDate: "2027-01-04", dueDate: "2027-01-15", note: "Ghi chú BV 28/12 — Chờ KQ nén mẫu đạt mới tháo CP, cắt ty & vệ sinh" },
    { id: "hz_nc_07", layerId: "", name: "Tháo dỡ ván khuôn còn lại (Hố H1, H2, Hố thu, Hố pit thang máy, thép hộp chân vách hầm)", zone: "H1, H2, Hố thu, Hố pit, Vách hầm", team: "Ncons · Tổ cốp pha", status: "Đang làm", progress: 15, planQty: 1, doneQty: 0.15, unit: "bộ", estManDays: 36, startDate: "2027-01-02", dueDate: "2027-01-12", note: "Mục 2a BB 30/12 — Tháo gọn cuốn chiếu để mở mặt bằng cắt gờ & đục tẩy" },
    { id: "hz_nc_08", layerId: "", name: "Nắn chỉnh, vệ sinh thép cột/vách chờ & lập biện pháp khoan cấy thép cháy nặng", zone: "Toàn mặt bằng móng (phần Ncons)", team: "Ncons · Tổ cốt thép", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 24, startDate: "2027-01-02", dueDate: "2027-01-13", note: "Mục 2b BB 30/12 — Cột/vách cháy nặng trình biện pháp khoan cấy trước 04/01" },
    { id: "hz_nc_09", layerId: "", name: "Cắt gờ bê tông các hố H1, H2", zone: "Hố H1, H2", team: "Ncons · Tổ cắt/đục BT", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 12, startDate: "2027-01-03", dueDate: "2027-01-12", note: "Mục 2c BB 30/12 — Triển khai ngay sau khi tháo cốp pha H1, H2" },
    { id: "hz_nc_10", layerId: "", name: "Đục, tẩy bê tông chân vách, cột, mặt nền (phần Ncons)", zone: "Toàn mặt bằng móng (phần Ncons)", team: "Ncons · Tổ cắt/đục BT", status: "Đang làm", progress: 10, planQty: 1, doneQty: 0.1, unit: "bộ", estManDays: 20, startDate: "2027-01-02", dueDate: "2027-01-13", note: "Mục 2c BB 30/12 — Cuốn chiếu theo từng bể bàn giao" },
    { id: "hz_nc_11", layerId: "", name: "Mài ráp lại mạch ngừng bê tông", zone: "Các tuyến mạch ngừng (phần Ncons)", team: "Ncons · Tổ hoàn thiện BT", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 14, startDate: "2027-01-03", dueDate: "2027-01-13", note: "Mục 2c BB 30/12 — Mài sạch, ráp phẳng mạch ngừng" },
    { id: "hz_nc_12", layerId: "", name: "Xử lý nứt dọc mặt bê tông mạch ngừng (lập biện pháp thống nhất + thi công)", zone: "Tuyến mạch ngừng nứt dọc", team: "Ncons · Tổ hoàn thiện BT", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 10, startDate: "2027-01-03", dueDate: "2027-01-14", note: "Mục 2c BB 30/12 — Thống nhất biện pháp với Phú Xuân trước 04/01" },
    { id: "hz_nc_13", layerId: "purple", name: "Lỗ mở biện pháp — Bể 1 (Trục X9–X14): Thép + VK + Đổ BT + Tháo dỡ + Dọn dẹp", zone: "Bể 1 · Trục X9–X14", team: "Tổ màu Tím (Ncons)", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 18, startDate: "2027-01-03", dueDate: "2027-01-15", note: "Mục 2d BB 30/12 — Đổ BT chậm nhất 10/01 để tháo dỡ xong trước 15/01" },
    { id: "hz_nc_14", layerId: "red", name: "Lỗ mở biện pháp — Bể chân cẩu CT5: Thép + VK + Đổ BT + Tháo dỡ + Dọn dẹp", zone: "Bể chân cẩu CT5", team: "Tổ màu Đỏ (Ncons)", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 16, startDate: "2027-01-03", dueDate: "2027-01-15", note: "Mục 2d BB 30/12 — Đổ BT chậm nhất 10/01 để tháo dỡ xong trước 15/01" },
    { id: "hz_nc_15", layerId: "", name: "Xử lý Defect sàn bê tông (phần Ncons — sau khi trắc đạc bắn khoanh vùng)", zone: "Sàn bê tông tổng thể (phần Ncons)", team: "Ncons · Tổ hoàn thiện BT", status: "Đang chờ", progress: 0, planQty: 1, doneQty: 0, unit: "bộ", estManDays: 18, startDate: "2027-01-05", dueDate: "2027-01-15", note: "Mục 2e BB 30/12 — Cập nhật KL & công thực sau khi trắc đạc khoanh vùng" }
  ];

  function resolvePresetTeamName(item) {
    if (item.layerId) {
      const l = getLayer(item.layerId);
      if (l && l.note && l.note.team && l.note.team.trim()) return l.note.team.trim();
    }
    return item.team;
  }

  function loadHorizonMeetingPlan() {
    if (!Array.isArray(state.progressTasks)) state.progressTasks = [];
    state.progressTasks = state.progressTasks.filter((t) => !(t.id && t.id.startsWith("hz_bb_")));
    const existingIds = new Set(state.progressTasks.map((t) => t.id));
    let added = 0;
    for (const item of HORIZON_BB3012_TASKS) {
      if (!existingIds.has(item.id)) {
        state.progressTasks.push({ ...item, team: resolvePresetTeamName(item), updatedAt: Date.now() });
        added++;
      }
    }
    if (added === 0) {
      if (window.confirm("15 hạng mục riêng Ncons đã có trong danh sách. Bạn có muốn đồng bộ lại tên tổ đội theo màu bản vẽ & công định mức chuẩn?")) {
        const byId = new Map(HORIZON_BB3012_TASKS.map((x) => [x.id, x]));
        state.progressTasks = state.progressTasks.map((t) => byId.has(t.id) ? { ...byId.get(t.id), team: resolvePresetTeamName(byId.get(t.id)), updatedAt: Date.now() } : t);
        markDirty(true);
        renderProgressView();
        showToast("Đã đồng bộ lại 15 hạng mục Kế hoạch Ncons!");
      }
      return;
    }
    if ($("progSortSelect")) $("progSortSelect").value = "due";
    markDirty(true);
    renderProgressView();
    showToast("Đã nạp " + added + " hạng mục riêng Ncons (gắn màu tổ đội & tháo CP khu 1-3, 2-3)!");
  }

  function isoDaysDiff(fromIso, toIso) {
    if (!fromIso || !toIso) return null;
    const a = new Date(fromIso + "T00:00:00");
    const b = new Date(toIso + "T00:00:00");
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return null;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function computeTaskManpower(t, todayIso) {
    const st = normalizeProgressStatus(t.status);
    const est = Math.max(0, Number(t.estManDays) || 0);
    const pct = Math.max(0, Math.min(100, Number(t.progress) || 0));
    if (st === "Đã hoàn thành" || est <= 0) {
      return { remManDays: 0, daysLeft: 0, workers8h: 0, workers10h: 0, isOverdue: false, isToday: false };
    }
    const remManDays = Number((est * (1 - pct / 100)).toFixed(1));
    const diff = isoDaysDiff(todayIso, t.dueDate);
    const isOverdue = diff !== null && diff < 0;
    const isToday = diff === 0;
    const daysLeft = diff === null ? 7 : Math.max(1, diff + 1);
    const workers8h = Math.ceil(remManDays / daysLeft);
    const workers10h = Math.ceil(remManDays / (daysLeft * 1.25));
    return { remManDays, daysLeft, workers8h, workers10h, isOverdue, isToday };
  }

  function renderProgressManpower(tasks, todayIso) {
    const wrap = $("progManpowerWrap");
    if (!wrap) return;
    const active = (tasks || []).filter((t) => normalizeProgressStatus(t.status) !== "Đã hoàn thành" && Number(t.estManDays) > 0);
    if (active.length === 0) {
      wrap.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<strong style="font-size:12.5px;color:#e2e8f0;">👷 Dự trù nhân công Ncons theo tổ đội &amp; màu bản vẽ</strong>' +
          '<span style="font-size:11.5px;color:#94a3b8;">Bấm <b>📋 Nạp KH Ncons</b> hoặc nhập <b>Công ĐM ước tính</b> để tự động tính số thợ cần mỗi ngày theo từng tổ màu.</span>' +
        '</div>';
      return;
    }

    const crewMap = new Map();
    const urgentLines = [];
    let totalRem = 0;
    let totalDaily8 = 0;

    for (const t of active) {
      const mp = computeTaskManpower(t, todayIso);
      totalRem += mp.remManDays;
      totalDaily8 += mp.workers8h;
      const layer = t.layerId ? getLayer(t.layerId) : null;
      const key = layer ? ("layer:" + layer.id) : ("team:" + (t.team || "Chưa phân tổ"));
      const label = layer
        ? (((layer.note && layer.note.team) ? layer.note.team : (t.team || ("Tổ màu " + layer.name))) + " [" + layer.name + "]")
        : (t.team || "Chưa phân tổ");
      const color = layer ? layer.color : "#38bdf8";
      if (!crewMap.has(key)) crewMap.set(key, { label, color, rem: 0, w8: 0, cnt: 0, isLayer: !!layer });
      const g = crewMap.get(key);
      g.rem += mp.remManDays;
      g.w8 += mp.workers8h;
      g.cnt++;

      if (mp.isOverdue || mp.isToday || mp.daysLeft <= 3) {
        const tag = mp.isOverdue ? "QUÁ HẠN" : (mp.isToday ? "HẠN HÔM NAY" : ("Còn " + mp.daysLeft + " ngày"));
        urgentLines.push("• <b>" + escapeHtml(t.name) + "</b> (" + escapeHtml(t.team || "Chưa gán") + ") — <b>" + tag + "</b>: còn " + mp.remManDays + " công → cần <b>" + mp.workers8h + " thợ</b> (8h) hoặc <b>" + mp.workers10h + " thợ</b> (OT 10h)");
      }
    }

    const crews = Array.from(crewMap.values()).sort((a, b) => (b.isLayer - a.isLayer) || (b.w8 - a.w8));
    const totalDaily10 = Math.ceil(totalDaily8 / 1.25);

    wrap.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
        '<strong style="font-size:12.5px;color:#f8fafc;">👷 Nhu cầu nhân công Ncons theo Tổ đội / Màu bản vẽ (từ ' + formatViDate(todayIso) + ')</strong>' +
        '<span style="font-size:11.5px;color:#38bdf8;">Tổng còn: <b>' + totalRem.toFixed(1) + ' công</b> · Tổng đỉnh: <b>' + totalDaily8 + ' thợ/ngày</b> (ca 8h) hoặc <b>' + totalDaily10 + ' thợ</b> (OT 10h)</span>' +
      '</div>' +
      '<div class="mp-grid">' +
        crews.map((c) =>
          '<div class="mp-box" style="border-left:3px solid ' + escapeHtml(c.color) + ';">' +
            '<div class="mp-box-head"><span><span class="swatch-dot" style="display:inline-block;width:8px;height:8px;margin-right:5px;vertical-align:middle;background:' + escapeHtml(c.color) + ';"></span>' + escapeHtml(c.label) + '</span><span style="color:#94a3b8;">' + c.cnt + ' mục</span></div>' +
            '<div class="mp-box-num" style="color:' + escapeHtml(c.color) + ';">' + c.w8 + ' thợ/ngày</div>' +
            '<div class="mp-box-sub">Còn ' + c.rem.toFixed(1) + ' công · Ca 10h OT: ~' + Math.ceil(c.w8 / 1.25) + ' thợ</div>' +
          '</div>'
        ).join("") +
      '</div>' +
      (urgentLines.length ? '<div class="mp-urgent-strip"><strong>🚨 Hạng mục Ncons cần ưu tiên gấp (≤ 3 ngày / quá hạn):</strong><br>' + urgentLines.slice(0, 6).join("<br>") + '</div>' : "");
  }

  function renderProgressView() {
    const kpiBox = $("progKpiStrip");
    const overallBox = $("progOverallWrap");
    const listBox = $("progList");
    if (!kpiBox || !listBox) return;
    if (!Array.isArray(state.progressTasks)) state.progressTasks = [];

    const summary = getProgressSummary();
    const activeFilter = ($("progStatusFilter") && $("progStatusFilter").value) || "all";
    const searchQ = (($("progSearchInput") && $("progSearchInput").value) || "").trim().toLowerCase();
    const sortBy = ($("progSortSelect") && $("progSortSelect").value) || "status";
    const today = todayIsoDate();

    const kpis = [
      { key: "all", label: "Tổng hạng mục", val: summary.total, sub: "Tiến độ TB: " + summary.avgProgress + "%", cls: "kpi-ok" },
      { key: "Đang làm", label: "🔨 Đang làm", val: summary.doing, sub: "Đang triển khai", cls: "kpi-ok" },
      { key: "Đang chờ", label: "⏳ Đang chờ", val: summary.waiting, sub: "Chưa khởi công", cls: "" },
      { key: "Chờ nghiệm thu", label: "🔍 Chờ nghiệm thu", val: summary.inspect, sub: "Chờ kiểm tra TVGS", cls: "kpi-warn" },
      { key: "Đã hoàn thành", label: "✅ Đã hoàn thành", val: summary.done, sub: "Đạt 100%", cls: "kpi-good" },
      { key: "Tạm dừng", label: "⏸️ Tạm dừng", val: summary.paused, sub: summary.overdue > 0 ? ("⚠️ " + summary.overdue + " quá hạn") : "Vướng mắc", cls: summary.paused > 0 || summary.overdue > 0 ? "kpi-bad" : "" }
    ];

    kpiBox.innerHTML = kpis.map((k) =>
      '<div class="kpi-card is-clickable' + (activeFilter === k.key ? " is-selected" : "") + '" data-prog-kpi="' + escapeHtml(k.key) + '">' +
        '<span class="kpi-label">' + escapeHtml(k.label) + '</span>' +
        '<span class="kpi-val ' + k.cls + '">' + k.val + '</span>' +
        '<span class="kpi-sub">' + escapeHtml(k.sub) + '</span>' +
      '</div>'
    ).join("");

    kpiBox.querySelectorAll("[data-prog-kpi]").forEach((el) => {
      el.addEventListener("click", () => {
        if ($("progStatusFilter")) $("progStatusFilter").value = el.dataset.progKpi;
        renderProgressView();
      });
    });

    if (overallBox) {
      const fillColor = summary.avgProgress >= 80 ? "#22c55e" : (summary.avgProgress >= 40 ? "#38bdf8" : "#f59e0b");
      overallBox.innerHTML =
        '<div class="prog-overall-head">' +
          '<strong>📈 Tiến độ tổng thể dự án (' + escapeHtml(state.pdfName || "Bản vẽ hiện tại") + ')</strong>' +
          '<span><strong style="color:' + fillColor + ';">' + summary.avgProgress + '%</strong> · ' + summary.done + '/' + summary.total + ' hạng mục hoàn thành' +
            (summary.overdue > 0 ? ' · <span class="due-overdue">⚠️ ' + summary.overdue + ' quá hạn</span>' : "") + '</span>' +
        '</div>' +
        '<div class="prog-track"><div class="prog-fill" style="width:' + summary.avgProgress + '%;background:' + fillColor + ';"></div></div>';
    }
    renderProgressManpower(state.progressTasks, today);

    let items = state.progressTasks.slice();
    if (activeFilter !== "all") {
      items = items.filter((t) => normalizeProgressStatus(t.status) === activeFilter);
    }
    if (searchQ) {
      items = items.filter((t) =>
        (t.name || "").toLowerCase().includes(searchQ) ||
        (t.zone || "").toLowerCase().includes(searchQ) ||
        (t.team || "").toLowerCase().includes(searchQ) ||
        (t.note || "").toLowerCase().includes(searchQ)
      );
    }
    items.sort((a, b) => {
      if (sortBy === "due") {
        const da = a.dueDate || "9999-99-99";
        const db = b.dueDate || "9999-99-99";
        return da.localeCompare(db);
      }
      if (sortBy === "progress_asc") return (a.progress || 0) - (b.progress || 0);
      if (sortBy === "progress_desc") return (b.progress || 0) - (a.progress || 0);
      if (sortBy === "updated") return (b.updatedAt || 0) - (a.updatedAt || 0);
      const oa = PROGRESS_STATUS_ORDER[normalizeProgressStatus(a.status)] ?? 9;
      const ob = PROGRESS_STATUS_ORDER[normalizeProgressStatus(b.status)] ?? 9;
      if (oa !== ob) return oa - ob;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });

    if (items.length === 0) {
      listBox.innerHTML =
        '<div class="empty-panel-state">' +
          '<strong>Chưa có hạng mục tiến độ nào' + (activeFilter !== "all" || searchQ ? " khớp bộ lọc" : "") + '</strong>' +
          '<span>Bấm <b>➕ Thêm hạng mục</b> để tạo mới hoặc bấm <b>🔄 Đồng bộ từ bản vẽ</b> để lấy tự động các lớp màu &amp; diện tích m² đã khoanh.</span>' +
        '</div>';
      return;
    }

    listBox.innerHTML = items.map((t) => {
      const normSt = normalizeProgressStatus(t.status);
      const meta = statusMeta(normSt);
      const layer = t.layerId ? getLayer(t.layerId) : null;
      const borderCol = layer ? layer.color : meta.border;
      const isOverdue = !!(t.dueDate && t.dueDate < today && normSt !== "Đã hoàn thành");
      const mp = computeTaskManpower(t, today);
      const pct = Math.max(0, Math.min(100, Math.round(Number(t.progress) || 0)));
      const qtyText = (t.planQty > 0 || t.doneQty > 0)
        ? (formatNum(t.doneQty) + (t.planQty > 0 ? (" / " + formatNum(t.planQty)) : "") + " " + escapeHtml(t.unit || "m²"))
        : "Chưa nhập KL";
      const layerBadge = layer
        ? '<span class="doc-badge" style="border-color:' + escapeHtml(layer.color) + ';background:rgba(15,23,42,0.7);color:#f8fafc;">' +
            '<span class="swatch-dot" style="display:inline-block;width:8px;height:8px;margin-right:4px;vertical-align:middle;background:' + escapeHtml(layer.color) + ';"></span>' +
            escapeHtml(layer.name) + '</span>'
        : "";
      const mpBadge = mp.remManDays > 0
        ? '<span class="mp-badge' + ((mp.isOverdue || mp.isToday || mp.daysLeft <= 2) ? ' is-urgent' : '') + '">👥 Cần ' + mp.workers8h + ' thợ/ngày (còn ' + mp.remManDays + ' công · ' + mp.daysLeft + ' ngày)</span>'
        : "";
      return '<div class="prog-card" style="border-left-color:' + escapeHtml(borderCol) + ';">' +
        '<div class="prog-card-top">' +
          '<div class="prog-card-title">' + escapeHtml(t.name) + layerBadge + '</div>' +
          '<span class="status-pill ' + meta.cls + '">' + meta.label + '</span>' +
        '</div>' +
        '<div class="prog-meta-row">' +
          (t.zone ? '<span>📍 ' + escapeHtml(t.zone) + '</span>' : "") +
          (t.team ? '<span>👷 ' + escapeHtml(t.team) + '</span>' : "") +
          '<span>📐 KL: <strong>' + qtyText + '</strong></span>' +
          (t.startDate ? '<span>🗓️ BĐ: ' + formatViDate(t.startDate) + '</span>' : "") +
          (t.dueDate ? '<span class="' + (isOverdue ? "due-overdue" : "") + '">⏰ Hạn: ' + formatViDate(t.dueDate) + (isOverdue ? " (Quá hạn)" : (mp.isToday ? " (HÔM NAY)" : "")) + '</span>' : "") +
          mpBadge +
        '</div>' +
        '<div class="prog-card-controls">' +
          '<select data-prog-st="' + escapeHtml(t.id) + '" aria-label="Đổi trạng thái" style="padding:4px 7px;font-size:12px;">' +
            PROGRESS_STATUSES.map((s) => '<option value="' + s + '"' + (normSt === s ? " selected" : "") + '>' + s + '</option>').join("") +
          '</select>' +
          '<div class="prog-slider-wrap">' +
            '<input type="range" min="0" max="100" step="5" value="' + pct + '" data-prog-pct="' + escapeHtml(t.id) + '">' +
            '<strong style="min-width:36px;text-align:right;font-size:12px;color:#38bdf8;">' + pct + '%</strong>' +
          '</div>' +
        '</div>' +
        (t.note ? '<div style="font-size:11.5px;color:#94a3b8;">📝 ' + escapeHtml(t.note) + '</div>' : "") +
        '<div class="prog-card-actions">' +
          (layer ? '<button type="button" data-prog-jump="' + escapeHtml(layer.id) + '" title="Mở bản vẽ và chọn lớp màu này">🎯 Xem bản vẽ</button>' : "") +
          '<button type="button" data-prog-labor="' + escapeHtml(t.id) + '" title="Ghi nhận công nhật cho hạng mục này">👷 Chấm công</button>' +
          '<button type="button" data-prog-edit="' + escapeHtml(t.id) + '">✏️ Sửa</button>' +
          '<button type="button" class="btn-danger" data-prog-del="' + escapeHtml(t.id) + '">🗑️</button>' +
        '</div>' +
      '</div>';
    }).join("");

    listBox.querySelectorAll("[data-prog-st]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const t = state.progressTasks.find((x) => x.id === sel.dataset.progSt);
        if (!t) return;
        t.status = normalizeProgressStatus(sel.value);
        if (t.status === "Đã hoàn thành") {
          t.progress = 100;
          if (t.planQty > 0) t.doneQty = t.planQty;
        } else if (t.status === "Đang làm" && t.progress === 0) {
          t.progress = 10;
        }
        t.updatedAt = Date.now();
        syncTaskBackToLayer(t);
        markDirty(true);
        renderProgressView();
      });
    });

    listBox.querySelectorAll("[data-prog-pct]").forEach((rng) => {
      rng.addEventListener("input", () => {
        const t = state.progressTasks.find((x) => x.id === rng.dataset.progPct);
        if (!t) return;
        const v = parseInt(rng.value, 10) || 0;
        t.progress = v;
        if (t.planQty > 0) t.doneQty = Number(((t.planQty * v) / 100).toFixed(2));
        if (v === 100) t.status = "Đã hoàn thành";
        else if (v > 0 && t.status === "Đang chờ") t.status = "Đang làm";
        t.updatedAt = Date.now();
        if (rng.nextElementSibling) rng.nextElementSibling.textContent = v + "%";
        syncTaskBackToLayer(t);
        markDirty(true);
      });
      rng.addEventListener("change", () => renderProgressView());
    });

    listBox.querySelectorAll("[data-prog-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lid = btn.dataset.progJump;
        const l = getLayer(lid);
        if (l) {
          l.visible = true;
          state.activeLayerId = lid;
          renderAll();
        }
        switchTab("draw");
        showToast("Đang chọn lớp màu: " + (l ? l.name : lid));
      });
    });

    listBox.querySelectorAll("[data-prog-labor]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = state.progressTasks.find((x) => x.id === btn.dataset.progLabor);
        if (!t) return;
        switchTab("labor");
        openLaborModal(null, { taskId: t.id, workName: t.name, team: t.team, unit: t.unit });
      });
    });

    listBox.querySelectorAll("[data-prog-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openProgressModal(btn.dataset.progEdit));
    });

    listBox.querySelectorAll("[data-prog-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!window.confirm("Xóa hạng mục tiến độ này?")) return;
        state.progressTasks = state.progressTasks.filter((x) => x.id !== btn.dataset.progDel);
        markDirty(true);
        renderProgressView();
      });
    });
  }

  function openProgressModal(editId) {
    const layerSel = $("progLayerSelect");
    if (layerSel) {
      layerSel.innerHTML = '<option value="">-- Không liên kết lớp màu --</option>' +
        state.layers.map((l) => {
          const st = layerStats(l.id);
          return '<option value="' + escapeHtml(l.id) + '">' + escapeHtml(l.name) + ' (' + st.totalM2.toFixed(1) + ' m²)</option>';
        }).join("");
    }
    const existing = editId ? (state.progressTasks || []).find((x) => x.id === editId) : null;
    $("modalProgTitle").textContent = existing ? "✏️ Sửa hạng mục tiến độ" : "📊 Thêm hạng mục tiến độ thi công";
    $("progEditId").value = existing ? existing.id : "";
    $("progNameInput").value = existing ? existing.name : "";
    $("progZoneInput").value = existing ? existing.zone : "";
    $("progTeamInput").value = existing ? existing.team : "";
    $("progLayerSelect").value = existing ? (existing.layerId || "") : "";
    $("progStatusInput").value = existing ? normalizeProgressStatus(existing.status) : "Đang làm";
    $("progPlanQtyInput").value = existing && existing.planQty ? existing.planQty : "";
    $("progDoneQtyInput").value = existing && existing.doneQty ? existing.doneQty : "";
    $("progUnitInput").value = existing ? (existing.unit || "m²") : "m²";
    const pct = existing ? Math.round(Number(existing.progress) || 0) : 0;
    $("progPctInput").value = pct;
    $("progPctVal").textContent = pct + "%";
    $("progStartInput").value = existing ? (existing.startDate || "") : todayIsoDate();
    $("progDueInput").value = existing ? (existing.dueDate || "") : "";
    if ($("progEstManDaysInput")) $("progEstManDaysInput").value = existing && existing.estManDays ? existing.estManDays : "";
    $("progNoteInput").value = existing ? (existing.note || "") : "";
    openModal("modalProgressItem");
  }

  function saveProgressModal() {
    const name = ($("progNameInput").value || "").trim();
    if (!name) { showToast("Vui lòng nhập tên hạng mục"); return; }
    if (!Array.isArray(state.progressTasks)) state.progressTasks = [];
    const editId = ($("progEditId").value || "").trim();
    const status = normalizeProgressStatus($("progStatusInput").value);
    const planQty = Math.max(0, parseFloat($("progPlanQtyInput").value) || 0);
    let doneQty = Math.max(0, parseFloat($("progDoneQtyInput").value) || 0);
    let progress = Math.max(0, Math.min(100, parseInt($("progPctInput").value, 10) || 0));
    if (status === "Đã hoàn thành") {
      progress = 100;
      if (planQty > 0 && doneQty === 0) doneQty = planQty;
    } else if (planQty > 0 && doneQty > 0 && progress === 0) {
      progress = Math.min(100, Math.round((doneQty / planQty) * 100));
    }
    const payload = {
      id: editId || ("pt_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)),
      name,
      zone: ($("progZoneInput").value || "").trim(),
      layerId: $("progLayerSelect").value || "",
      team: ($("progTeamInput").value || "").trim(),
      status,
      progress,
      planQty,
      doneQty,
      unit: $("progUnitInput").value || "m²",
      estManDays: Math.max(0, parseFloat(($("progEstManDaysInput") && $("progEstManDaysInput").value) || "0") || 0),
      startDate: $("progStartInput").value || "",
      dueDate: $("progDueInput").value || "",
      note: ($("progNoteInput").value || "").trim(),
      updatedAt: Date.now()
    };
    const idx = state.progressTasks.findIndex((x) => x.id === payload.id);
    if (idx >= 0) state.progressTasks[idx] = payload;
    else state.progressTasks.unshift(payload);
    syncTaskBackToLayer(payload);
    markDirty(true);
    closeModal("modalProgressItem");
    renderProgressView();
    showToast(idx >= 0 ? "Đã cập nhật hạng mục tiến độ" : "Đã thêm hạng mục tiến độ mới");
  }

  function buildProgressZaloSummary() {
    const summary = getProgressSummary();
    const tasks = state.progressTasks || [];
    const lines = [
      "📊 BÁO CÁO TIẾN ĐỘ THI CÔNG — " + formatViDate(todayIsoDate()),
      state.pdfName ? ("📄 Bản vẽ: " + state.pdfName) : "📄 Dự án Horizon",
      "📈 Tổng quan: " + summary.avgProgress + "% (" + summary.done + "/" + summary.total + " hoàn thành | " + summary.doing + " đang làm | " + summary.waiting + " đang chờ | " + summary.inspect + " chờ NT" + (summary.paused > 0 ? (" | " + summary.paused + " tạm dừng") : "") + ")",
      "--------------------------------"
    ];
    const groups = ["Đang làm", "Chờ nghiệm thu", "Đang chờ", "Tạm dừng", "Đã hoàn thành"];
    for (const st of groups) {
      const list = tasks.filter((t) => normalizeProgressStatus(t.status) === st);
      if (list.length === 0) continue;
      lines.push(statusMeta(st).label.toUpperCase() + " (" + list.length + "):");
      for (const t of list) {
        const mp = computeTaskManpower(t, todayIsoDate());
        const qty = (t.planQty > 0 || t.doneQty > 0) ? (" | KL: " + formatNum(t.doneQty) + (t.planQty > 0 ? ("/" + formatNum(t.planQty)) : "") + " " + t.unit) : "";
        const mpTxt = mp.remManDays > 0 ? (" | Cần " + mp.workers8h + " thợ/ngày (còn " + mp.remManDays + " công)") : "";
        lines.push("  • " + t.name + " — " + (t.progress || 0) + "%" + qty + mpTxt + (t.team ? (" (" + t.team + ")") : "") + (t.dueDate ? (" · Hạn " + formatViDate(t.dueDate)) : "") + (t.note ? (" — " + t.note) : ""));
      }
    }
    return lines.join("\n");
  }

  function exportProgressCsv() {
    const today = todayIsoDate();
    const header = ["Hạng mục", "Khu vực", "Tổ đội", "Trạng thái", "Tiến độ (%)", "KL kế hoạch", "KL đã làm", "Đơn vị", "Công ĐM ước tính", "Công còn lại", "Thợ cần/ngày (8h)", "Ngày bắt đầu", "Hạn hoàn thành", "Ghi chú"];
    const rows = (state.progressTasks || []).map((t) => {
      const mp = computeTaskManpower(t, today);
      return [t.name, t.zone, t.team, normalizeProgressStatus(t.status), t.progress || 0, t.planQty || 0, t.doneQty || 0, t.unit || "m²", t.estManDays || 0, mp.remManDays, mp.workers8h, t.startDate || "", t.dueDate || "", t.note || ""];
    });
    const csv = [header].concat(rows).map((r) => r.map(csvEscape).join(",")).join("\r\n");
    downloadCsvText(csv, "horizon_tien_do_" + today + ".csv");
  }

  // --- Daily Labor Management & Efficiency Evaluation (TT 38/2026/TT-BXD Basic Norms + Custom OT) ---
  const LABOR_NORM_REFS = [
    // 1. Đào đất, Cọc & Hố đào sâu (AB / AC)
    { id: "ab_2511_2", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.2511", name: "Đào hố móng / hố pit bằng máy đào kết hợp sửa thủ công (Đất cấp II)", normPerManDay: 8.33, unit: "m³", manDaysPerUnit: "0,12 công/m³", refNote: "TT 38/2026/TT-BXD · Phần nhân công sửa hố kết hợp máy đào" },
    { id: "ab_2511_3", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.2511", name: "Đào hố móng / hố pit bằng máy đào kết hợp sửa thủ công (Đất cấp III)", normPerManDay: 5.56, unit: "m³", manDaysPerUnit: "0,18 công/m³", refNote: "TT 38/2026/TT-BXD · Phần nhân công sửa hố kết hợp máy đào" },
    { id: "ab_1131_1", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.1131", name: "Đào sửa hố móng thủ công — Đất cấp I", normPerManDay: 1.79, unit: "m³", manDaysPerUnit: "0,56 công/m³", refNote: "TT 38/2026/TT-BXD · Rộng ≤3m, sâu ≤1m" },
    { id: "ab_1131_2", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.1131", name: "Đào sửa hố móng thủ công — Đất cấp II", normPerManDay: 1.22, unit: "m³", manDaysPerUnit: "0,82 công/m³", refNote: "TT 38/2026/TT-BXD · Rộng ≤3m, sâu ≤1m" },
    { id: "ab_1131_3", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.1131", name: "Đào sửa hố móng thủ công — Đất cấp III", normPerManDay: 0.81, unit: "m³", manDaysPerUnit: "1,24 công/m³", refNote: "TT 38/2026/TT-BXD · Rộng ≤3m, sâu ≤1m" },
    { id: "ac_321", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AA.221", name: "Đập / phá đầu cọc khoan nhồi bê tông cốt thép (máy nén khí / búa đục)", normPerManDay: 0.45, unit: "m³", manDaysPerUnit: "2,22 công/m³", refNote: "TT 38/2026/TT-BXD · Phá BT đầu cọc + nắn sạch thép chờ" },
    { id: "ac_322", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AA.222", name: "Phá đầu cọc ly tâm D500–D600 & làm sạch lồng thép neo", normPerManDay: 4.0, unit: "đầu cọc", manDaysPerUnit: "0,25 công/đầu cọc", refNote: "Tham chiếu thi công móng cọc nhà cao tầng" },
    { id: "ac_bar", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AA.223", name: "Xén đầu tường vây Barrette & đục nhám tạo liên kết dầm bo", normPerManDay: 0.38, unit: "m³", manDaysPerUnit: "2,63 công/m³", refNote: "TT 38/2026/TT-BXD · BT tường vây mác cao, thép dày" },
    { id: "ab_13", group: "1. Đào đất, Cọc & Hố đào sâu (AB / AC)", code: "AB.13", name: "Đắp cát / đất tôn nền hầm đầm cóc (K=0,95)", normPerManDay: 2.22, unit: "m³", manDaysPerUnit: "0,45 công/m³", refNote: "TT 38/2026/TT-BXD · Đầm từng lớp 20–25cm" },

    // 2. Cốt thép Đài móng & Móng băng / Móng bè (AF.611)
    { id: "af_611_10", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.6111", name: "Gia công & lắp dựng cốt thép đài móng, giằng móng — ĐK ≤10 mm", normPerManDay: 92, unit: "kg", manDaysPerUnit: "10,87 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép đai, thép cấu tạo đài/giằng móng" },
    { id: "af_611_18", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.6112", name: "Gia công & lắp dựng cốt thép đài móng, giằng móng — ĐK ≤18 mm", normPerManDay: 115, unit: "kg", manDaysPerUnit: "8,70 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép D12–D18 đài móng, giằng, bể ngầm" },
    { id: "af_611_gt18", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.6113", name: "Gia công & lắp dựng cốt thép đài móng, móng bè — ĐK >18 mm (D20–D32)", normPerManDay: 147, unit: "kg", manDaysPerUnit: "6,80 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép chịu lực chính đài cọc, móng bè" },
    { id: "af_611_gc", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.611-GC", name: "Riêng công tác GIA CÔNG (cắt, uốn) cốt thép đài móng tại bãi", normPerManDay: 333, unit: "kg", manDaysPerUnit: "3,00 công/tấn", refNote: "Tách ~38% định mức gia công tại bãi (cắt máy + uốn)" },
    { id: "af_611_ld", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.611-LD", name: "Riêng công tác LẮP DỰNG & BUỘC cốt thép đài móng tại hố móng", normPerManDay: 208, unit: "kg", manDaysPerUnit: "4,80 công/tấn", refNote: "Tách ~62% định mức lắp dựng tại hố đài móng" },
    { id: "af_611_cp", group: "2. Cốt thép Đài móng & Móng bè (AF.611)", code: "AF.671", name: "Nối cốt thép đài móng / cột / vách bằng ống nối ren Coupler (D20–D32)", normPerManDay: 32, unit: "mối", manDaysPerUnit: "0,031 công/mối", refNote: "TT 38/2026/TT-BXD · Tiện ren đầu thanh + vặn siết Coupler" },

    // 3. Cốt thép Sàn hầm, Dầm & Cột / Vách hầm (AF.614 - AF.617)
    { id: "af_617_10", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6171", name: "Gia công & lắp dựng cốt thép sàn hầm / bản đáy — ĐK ≤10 mm", normPerManDay: 89, unit: "kg", manDaysPerUnit: "11,24 công/tấn", refNote: "TT 38/2026/TT-BXD · Lưới thép sàn hầm D8–D10" },
    { id: "af_617_18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6172", name: "Gia công & lắp dựng cốt thép sàn hầm / bản đáy — ĐK ≤18 mm (D12–D18)", normPerManDay: 110, unit: "kg", manDaysPerUnit: "9,09 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép sàn hầm 2 lớp, bản đáy bể ngầm" },
    { id: "af_617_gt18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6173", name: "Gia công & lắp dựng cốt thép sàn hầm dày / sàn chuyển — ĐK >18 mm", normPerManDay: 133, unit: "kg", manDaysPerUnit: "7,52 công/tấn", refNote: "TT 38/2026/TT-BXD · Sàn đáy hầm dày, sàn chuyển chịu lực lớn" },
    { id: "af_617_gc", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.617-GC", name: "Riêng công tác GIA CÔNG cốt thép sàn hầm tại bãi", normPerManDay: 285, unit: "kg", manDaysPerUnit: "3,50 công/tấn", refNote: "Tách riêng phần cắt, uốn mỏ thép sàn hầm tại bãi" },
    { id: "af_617_ld", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.617-LD", name: "Riêng công tác RẢI & BUỘC cốt thép sàn hầm 2 lớp tại mặt bằng", normPerManDay: 175, unit: "kg", manDaysPerUnit: "5,70 công/tấn", refNote: "Tách riêng phần rải lưới, buộc kẽm, kê con kê bê tông" },
    { id: "af_617_ke", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.617-KE", name: "Gia công & lắp đặt thép kê (chân chó / ghế kê) sàn hầm 2 lớp", normPerManDay: 120, unit: "cái", manDaysPerUnit: "0,0083 công/cái", refNote: "Tham chiếu thi công sàn hầm 2 lớp (D12–D16)" },
    { id: "af_615_18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6152", name: "Gia công & lắp dựng cốt thép dầm, giằng sàn hầm — ĐK ≤18 mm", normPerManDay: 104, unit: "kg", manDaysPerUnit: "9,60 công/tấn", refNote: "TT 38/2026/TT-BXD · Dầm sàn hầm, giằng móng" },
    { id: "af_615_gt18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6153", name: "Gia công & lắp dựng cốt thép dầm, giằng sàn hầm — ĐK >18 mm", normPerManDay: 135, unit: "kg", manDaysPerUnit: "7,40 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép chủ dầm hầm D20–D32" },
    { id: "af_614_18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6142", name: "Gia công & lắp dựng cốt thép cột, vách hầm, lõi thang — ĐK ≤18 mm", normPerManDay: 98, unit: "kg", manDaysPerUnit: "10,20 công/tấn", refNote: "TT 38/2026/TT-BXD · Vách W250, vách bể ngầm, thép đai cột" },
    { id: "af_614_gt18", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.6143", name: "Gia công & lắp dựng cốt thép cột, vách hầm, lõi thang — ĐK >18 mm", normPerManDay: 123, unit: "kg", manDaysPerUnit: "8,10 công/tấn", refNote: "TT 38/2026/TT-BXD · Thép dọc cột/vách tầng hầm D20–D32" },
    { id: "af_68_kc", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "AF.681", name: "Khoan cấy thép chờ bằng keo Epoxy (D12–D25, sâu 10–15D)", normPerManDay: 28, unit: "lỗ", manDaysPerUnit: "0,036 công/lỗ", refNote: "TT 38/2026/TT-BXD & định mức công trường (khoan + thổi bụi + bơm keo + cắm thép)" },
    { id: "af_68_nc", group: "3. Cốt thép Sàn hầm, Dầm & Cột/Vách (AF.61)", code: "HT.TC", name: "Nắn chỉnh, căn tim & vệ sinh rỉ/vữa thép chờ vách, cột hầm", normPerManDay: 45, unit: "điểm", manDaysPerUnit: "0,022 công/điểm", refNote: "Tham chiếu công tác nghiệm thu bàn giao mặt bằng móng" },

    // 4. Cốp pha, Shoring & Giáo chống tầng hầm (AF.81 / AI)
    { id: "af_811_m", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.811", name: "Lắp dựng + tháo dỡ ván khuôn đài móng, giằng móng (trọn gói)", normPerManDay: 5.56, unit: "m²", manDaysPerUnit: "18,0 công/100m²", refNote: "TT 38/2026/TT-BXD · Ván khuôn phủ phim / định hình đài móng" },
    { id: "af_811_v", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.8112", name: "Lắp dựng cốp pha phủ phim vách hầm / bể ngầm / lõi thang (riêng lắp)", normPerManDay: 7.41, unit: "m²", manDaysPerUnit: "13,5 công/100m²", refNote: "TT 38/2026/TT-BXD · Quy đổi ~65% phần lắp dựng + ty xuyên" },
    { id: "af_8114", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.8114", name: "Lắp dựng cốp pha dầm, sàn hầm, ram dốc (riêng phần lắp)", normPerManDay: 7.14, unit: "m²", manDaysPerUnit: "14,0 công/100m²", refNote: "TT 38/2026/TT-BXD · Quy đổi ~65% phần lắp dựng" },
    { id: "af_811_pit", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.8115", name: "Lắp dựng cốp pha hố H1, H2, hố pit thang máy, hố thu sâu", normPerManDay: 5.88, unit: "m²", manDaysPerUnit: "17,0 công/100m²", refNote: "Hố sâu chật hẹp, chống tăng phức tạp" },
    { id: "af_81_thao", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.81-T", name: "Tháo dỡ & vệ sinh cốp pha vách / sàn / bể (riêng phần tháo)", normPerManDay: 18.18, unit: "m²", manDaysPerUnit: "5,5 công/100m²", refNote: "TT 38/2026/TT-BXD · Quy đổi ~30% phần tháo dỡ & xếp gọn" },
    { id: "af_81_thaopit", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AF.81-TP", name: "Tháo dỡ cốp pha hố H1/H2/hố pit & thép hộp chân vách hầm còn lại", normPerManDay: 12.5, unit: "m²", manDaysPerUnit: "8,0 công/100m²", refNote: "Hạng mục tháo dỡ khó trong hố sâu & chân vách hầm" },
    { id: "al_611", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AL.611", name: "Lắp dựng & tháo dỡ hệ giàn giáo chống siêu trọng sàn hầm (Ringlock/Pal)", normPerManDay: 14.3, unit: "m²", manDaysPerUnit: "7,0 công/100m²", refNote: "TT 38/2026/TT-BXD · Tính theo m² mặt bằng sàn hầm" },
    { id: "ai_119", group: "4. Cốp pha, Shoring & Giáo chống hầm (AF.81)", code: "AI.119", name: "Lắp dựng / tháo dỡ hệ văng chống thép hình H/I (Shoring hố đào)", normPerManDay: 0.42, unit: "tấn", manDaysPerUnit: "2,38 công/tấn", refNote: "TT 38/2026/TT-BXD · Kết hợp cẩu lắp dựng / tháo dỡ thanh chống" },

    // 5. Công tác Bê tông Nền móng & Sàn hầm (AF.1 - AF.3)
    { id: "af_11", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.111", name: "Đổ bê tông lót móng / đáy hầm (đá 4×6 hoặc BT thương phẩm)", normPerManDay: 2.5, unit: "m³", manDaysPerUnit: "0,40 công/m³", refNote: "TT 38/2026/TT-BXD · Đổ bơm/máng + san gạt phẳng" },
    { id: "af_321", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.321", name: "Đổ bê tông thương phẩm đài móng, bản đáy hầm, đáy bể bằng bơm", normPerManDay: 5.56, unit: "m³", manDaysPerUnit: "0,18 công/m³", refNote: "TT 38/2026/TT-BXD · Bơm bê tông + đầm dùi + bảo dưỡng" },
    { id: "af_322", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.322", name: "Đổ bê tông thương phẩm cột, vách hầm, lõi thang máy bằng bơm", normPerManDay: 3.03, unit: "m³", manDaysPerUnit: "0,33 công/m³", refNote: "TT 38/2026/TT-BXD · Đổ từng lớp vách hầm chống phân tầng" },
    { id: "af_323", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.323", name: "Đổ bê tông thương phẩm dầm, sàn hầm, ram dốc bằng bơm", normPerManDay: 4.17, unit: "m³", manDaysPerUnit: "0,24 công/m³", refNote: "TT 38/2026/TT-BXD · Bơm bê tông dầm sàn + đầm bàn/dùi" },
    { id: "af_xoa", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.HT1", name: "Cán thước, xoa phẳng hoàn thiện mặt bê tông sàn hầm / đáy bể", normPerManDay: 14.3, unit: "m²", manDaysPerUnit: "0,07 công/m²", refNote: "Xoa máy kết hợp hoàn thiện thủ công mép vách/cột" },
    { id: "af_hard", group: "5. Bê tông Nền móng & Sàn hầm (AF)", code: "AF.HT2", name: "Rải bột & xoa nền tăng cứng bề mặt (Hardener) sàn hầm", normPerManDay: 20.0, unit: "m²", manDaysPerUnit: "0,05 công/m²", refNote: "Thi công 2 lượt rải bột tăng cứng + máy xoa cánh quạt" },

    // 6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)
    { id: "ak_ws", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AF.911", name: "Lắp đặt băng cản nước Waterstop (PVC / băng tôn) mạch ngừng vách – đáy", normPerManDay: 22.0, unit: "md", manDaysPerUnit: "0,045 công/md", refNote: "TT 38/2026/TT-BXD · Cố định vào thép chờ + hàn nối nhiệt" },
    { id: "ak_sw", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AF.912", name: "Dán thanh trương nở (Swellstop) tại mạch ngừng cổ ống / chân vách", normPerManDay: 35.0, unit: "md", manDaysPerUnit: "0,029 công/md", refNote: "Vệ sinh bề mặt + quét keo lót + dán thanh trương nở" },
    { id: "ak_mk", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AK.931", name: "Thi công màng khò nóng / màng tự dính chống thấm đáy & vách hầm", normPerManDay: 11.1, unit: "m²", manDaysPerUnit: "0,09 công/m²", refNote: "TT 38/2026/TT-BXD · Quét primer + khò/dán chồng mí 10cm" },
    { id: "ak_9", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AK.911", name: "Quét chống thấm bề mặt 2 lớp gốc xi măng / tinh thể thẩm thấu (Sika)", normPerManDay: 16.67, unit: "m²", manDaysPerUnit: "0,06 công/m²", refNote: "TT 38/2026/TT-BXD · Quét 2 lớp vuông góc nhau" },
    { id: "ak_bo", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AK.941", name: "Bo góc chân tường vách–đáy hầm & dán lưới thủy tinh gia cường", normPerManDay: 25.0, unit: "md", manDaysPerUnit: "0,04 công/md", refNote: "Vữa polymer bo góc R50 + lưới gia cường chống nứt góc" },
    { id: "ak_bv", group: "6. Chống thấm Tầng hầm & Mạch ngừng (AK.9)", code: "AK.512", name: "Cán vữa / đổ bê tông bảo vệ lớp chống thấm đáy hầm (dày 30–50 mm)", normPerManDay: 12.5, unit: "m²", manDaysPerUnit: "0,08 công/m²", refNote: "TT 38/2026/TT-BXD · Bảo vệ màng chống thấm trước khi rải thép" },

    // 7. Xử lý Defect, Sửa lỗi & Bàn giao mặt bằng hầm (HT / QC)
    { id: "ht_duc", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.DUC", name: "Đục tẩy bê tông thừa chân vách, chân cột, mặt nền sàn hầm", normPerManDay: 4.5, unit: "m²", manDaysPerUnit: "0,22 công/m²", refNote: "Máy đục điện kết hợp đục tay gọn chân vách/cột" },
    { id: "ht_h1h2", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.H12", name: "Cắt mí tạo gờ hố H1, H2 bằng máy cắt bê tông + đục sửa cạnh", normPerManDay: 10.0, unit: "md", manDaysPerUnit: "0,10 công/md", refNote: "Định mức thực tế hoàn thiện hố H1/H2 bàn giao Phú Xuân" },
    { id: "ht_mai", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.MAI", name: "Mài ráp mạch ngừng bê tông bằng máy mài đĩa kim cương", normPerManDay: 18.0, unit: "md", manDaysPerUnit: "0,056 công/md", refNote: "Mài phẳng giáp nối đợt đổ bê tông & tẩy vữa bám" },
    { id: "ht_nut", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.NUT", name: "Xử lý vết nứt dọc mạch ngừng (cắt rãnh V, gắn kim, bơm keo Epoxy/PU)", normPerManDay: 6.5, unit: "md", manDaysPerUnit: "0,154 công/md", refNote: "Cắt chữ V + trám bề mặt + bơm áp lực keo Epoxy/PU" },
    { id: "ht_ty", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.TY", name: "Cắt ty, đục rộng & trám lỗ ty chống thấm vách bể (Sika Grout)", normPerManDay: 35.0, unit: "điểm", manDaysPerUnit: "0,029 công/điểm", refNote: "Cắt âm ty 2–3cm + quét kết nối + trám vữa không co ngót" },
    { id: "ht_def", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.DEF", name: "Đục sửa, vá khuyết tật rỗ tổ ong / defect sàn bê tông (vữa không co ngót)", normPerManDay: 3.5, unit: "m²", manDaysPerUnit: "0,286 công/m²", refNote: "Đục tới lớp BT đặc chắc + quét Latex + vá Sika Grout" },
    { id: "ht_vs", group: "7. Xử lý Defect & Bàn giao mặt bằng (QC)", code: "HT.VS", name: "Dọn vệ sinh công nghiệp mặt bằng móng/hầm bàn giao (gom xà bần, xịt rửa)", normPerManDay: 65.0, unit: "m²", manDaysPerUnit: "0,015 công/m²", refNote: "Thu gom phế thải, hút nước đọng, xịt rửa sạch mặt bằng" },

    // 8. Xây tường, Trát & Hoàn thiện bổ trợ (AE / AK)
    { id: "ae_221", group: "8. Xây tường, Trát & Hoàn thiện (AE / AK)", code: "AE.221", name: "Xây tường gạch thẳng dày 100–110 mm (tường bao/kỹ thuật hầm)", normPerManDay: 5.0, unit: "m²", manDaysPerUnit: "0,20 công/m²", refNote: "TT 38/2026/TT-BXD · Tường gạch ống/đặc dày ≤11cm" },
    { id: "ae_222", group: "8. Xây tường, Trát & Hoàn thiện (AE / AK)", code: "AE.222", name: "Xây tường gạch thẳng dày 200–220 mm", normPerManDay: 2.86, unit: "m²", manDaysPerUnit: "0,35 công/m²", refNote: "TT 38/2026/TT-BXD · Tường gạch dày ≤33cm" },
    { id: "ak_212", group: "8. Xây tường, Trát & Hoàn thiện (AE / AK)", code: "AK.212", name: "Trát tường trong dày 15 mm", normPerManDay: 6.25, unit: "m²", manDaysPerUnit: "0,16 công/m²", refNote: "TT 38/2026/TT-BXD · Vữa xi măng cát mịn" },
    { id: "ak_51", group: "8. Xây tường, Trát & Hoàn thiện (AE / AK)", code: "AK.51", name: "Lát nền gạch ceramic (400×400 – 600×600)", normPerManDay: 5.56, unit: "m²", manDaysPerUnit: "0,18 công/m²", refNote: "TT 38/2026/TT-BXD · Lát nền gạch hoàn thiện" }
  ];

  function populateLaborNormPresets() {
    const sel = $("laborNormPreset");
    if (!sel) return;
    const groups = [];
    const byGroup = {};
    for (const item of LABOR_NORM_REFS) {
      if (!byGroup[item.group]) { byGroup[item.group] = []; groups.push(item.group); }
      byGroup[item.group].push(item);
    }
    sel.innerHTML = '<option value="">-- Chọn công tác chuẩn (TT 38/2026/TT-BXD) hoặc tự nhập --</option>' +
      groups.map((g) =>
        '<optgroup label="' + escapeHtml(g) + '">' +
          byGroup[g].map((it) =>
            '<option value="' + escapeHtml(it.id) + '">[' + escapeHtml(it.code) + '] ' + escapeHtml(it.name) + ' — ' + formatNum(it.normPerManDay, 2) + ' ' + escapeHtml(it.unit) + '/công</option>'
          ).join("") +
        '</optgroup>'
      ).join("");
  }

  function renderNormRefList() {
    const box = $("normRefList");
    if (!box) return;
    const q = (($("normRefSearchInput") && $("normRefSearchInput").value) || "").trim().toLowerCase();
    const grpSel = $("normRefGroupFilter");
    if (grpSel && grpSel.options.length <= 1) {
      const allGrps = Array.from(new Set(LABOR_NORM_REFS.map((x) => x.group)));
      grpSel.innerHTML = '<option value="all">Tất cả nhóm (' + LABOR_NORM_REFS.length + ' định mức)</option>' +
        allGrps.map((g) => '<option value="' + escapeHtml(g) + '">' + escapeHtml(g) + '</option>').join("");
    }
    const gFilter = grpSel ? grpSel.value : "all";
    const filtered = LABOR_NORM_REFS.filter((it) => {
      if (gFilter !== "all" && it.group !== gFilter) return false;
      if (!q) return true;
      return it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q) || it.group.toLowerCase().includes(q) || it.refNote.toLowerCase().includes(q);
    });
    if (filtered.length === 0) {
      box.innerHTML = '<div class="empty-panel-state"><strong>Không tìm thấy đầu việc định mức phù hợp</strong></div>';
      return;
    }
    const groups = [];
    const byGroup = {};
    for (const it of filtered) {
      if (!byGroup[it.group]) { byGroup[it.group] = []; groups.push(it.group); }
      byGroup[it.group].push(it);
    }
    box.innerHTML = groups.map((g) =>
      '<div>' +
        '<div class="norm-group-title">' + escapeHtml(g) + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:6px;">' +
          byGroup[g].map((it) =>
            '<div class="norm-ref-row">' +
              '<div class="norm-ref-info">' +
                '<div><span class="norm-code-tag">' + escapeHtml(it.code) + '</span><strong>' + escapeHtml(it.name) + '</strong></div>' +
                '<div style="font-size:11px;color:#cbd5e1;">Chuẩn: <strong style="color:#38bdf8;">' + formatNum(it.normPerManDay, 2) + ' ' + escapeHtml(it.unit) + '/công</strong> · Hao phí: ' + escapeHtml(it.manDaysPerUnit) + '</div>' +
                '<div style="font-size:10.5px;color:#94a3b8;">' + escapeHtml(it.refNote) + '</div>' +
              '</div>' +
              '<button type="button" class="btn-primary" data-apply-norm="' + escapeHtml(it.id) + '" style="padding:5px 9px;font-size:11px;">➕ Chấm công</button>' +
            '</div>'
          ).join("") +
        '</div>' +
      '</div>'
    ).join("");

    box.querySelectorAll("[data-apply-norm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ref = LABOR_NORM_REFS.find((x) => x.id === btn.dataset.applyNorm);
        if (!ref) return;
        closeModal("modalNormRef");
        openLaborModal(null, {
          workName: ref.name,
          unit: ref.unit,
          normPerManDay: ref.normPerManDay,
          normRefId: ref.id
        });
      });
    });
  }

  function openNormRefModal() {
    if ($("normRefSearchInput")) $("normRefSearchInput").value = "";
    renderNormRefList();
    openModal("modalNormRef");
  }

  function calcLaborMetrics(log) {
    const workers = Math.max(0, Number(log && log.workers) || 0);
    const hoursPerWorker = Math.max(0, (log && log.hoursPerWorker !== undefined && log.hoursPerWorker !== "") ? (Number(log.hoursPerWorker) || 0) : 8);
    const regularHours = workers * hoursPerWorker;
    const regularManDays = regularHours / 8;

    const otHoursPerWorker = Math.max(0, Number(log && log.otHours) || 0);
    const rawOtWorkers = Number(log && log.otWorkers) || 0;
    const otWorkers = otHoursPerWorker > 0 ? (rawOtWorkers > 0 ? rawOtWorkers : workers) : 0;
    const otTotalHours = otWorkers * otHoursPerWorker;
    const otRawManDays = otTotalHours / 8;
    const otMultiplier = Math.max(0, (log && log.otMultiplier !== undefined && log.otMultiplier !== "" && isFinite(Number(log.otMultiplier))) ? Number(log.otMultiplier) : 1.5);
    const otPayManDays = otRawManDays * otMultiplier;

    const totalHours = regularHours + otTotalHours;
    const manDays = regularManDays + otRawManDays;       // Actual working man-days (8h eq) for true productivity
    const payManDays = regularManDays + otPayManDays;    // Payable man-days after OT multiplier
    const qtyDone = Math.max(0, Number(log && log.qtyDone) || 0);
    const norm = Math.max(0, Number(log && log.normPerManDay) || 0);
    const wage = Math.max(0, Number(log && log.wagePerDay) || 0);
    const actualProd = manDays > 0 ? (qtyDone / manDays) : 0;
    const efficiencyPct = (norm > 0 && manDays > 0) ? ((actualProd / norm) * 100) : null;
    const regularCost = regularManDays * wage;
    const otCost = otPayManDays * wage;
    const totalCost = regularCost + otCost;
    const unitLaborCost = qtyDone > 0 ? (totalCost / qtyDone) : 0;
    let grade = "Chưa đặt định mức";
    let gradeClass = "eff-na";
    let borderColor = "#64748b";
    if (efficiencyPct !== null) {
      if (efficiencyPct >= 105) { grade = "Vượt định mức"; gradeClass = "eff-high"; borderColor = "#22c55e"; }
      else if (efficiencyPct >= 90) { grade = "Đạt hiệu quả"; gradeClass = "eff-ok"; borderColor = "#38bdf8"; }
      else if (efficiencyPct >= 75) { grade = "Cần cải thiện"; gradeClass = "eff-warn"; borderColor = "#f59e0b"; }
      else { grade = "Kém hiệu quả"; gradeClass = "eff-low"; borderColor = "#ef4444"; }
    }
    return {
      workers, hoursPerWorker, regularHours, regularManDays,
      otWorkers, otHoursPerWorker, otTotalHours, otRawManDays, otMultiplier, otPayManDays,
      totalHours, manDays, payManDays, qtyDone, norm, wage,
      actualProd, efficiencyPct, regularCost, otCost, totalCost, unitLaborCost,
      grade, gradeClass, borderColor
    };
  }

  function getFilteredLaborLogs(opts) {
    const logs = Array.isArray(state.laborLogs) ? state.laborLogs : [];
    const refDate = (opts && opts.date) || laborSelectedDate || todayIsoDate();
    const range = (opts && opts.range) || ($("laborRangeMode") ? $("laborRangeMode").value : "day");
    const team = (opts && opts.team) || ($("laborTeamFilter") ? $("laborTeamFilter").value : "all");
    const min7d = shiftIsoDate(refDate, -6);
    return logs.filter((l) => {
      if (range === "day" && l.date !== refDate) return false;
      if (range === "7d" && (l.date < min7d || l.date > refDate)) return false;
      if (team !== "all" && (l.team || "Chưa rõ tổ đội") !== team) return false;
      return true;
    }).sort((a, b) => (b.date || "").localeCompare(a.date || "") || ((b.updatedAt || 0) - (a.updatedAt || 0)));
  }

  function getLaborSummary(opts) {
    const items = getFilteredLaborLogs(opts);
    let totalWorkers = 0;
    let totalManDays = 0;
    let totalPayManDays = 0;
    let totalOtHours = 0;
    let totalOtCost = 0;
    let totalCost = 0;
    let weightedEffNum = 0;
    let weightedEffDen = 0;
    let goodCount = 0;
    let lowCount = 0;
    const byTeam = {};
    for (const l of items) {
      const m = calcLaborMetrics(l);
      totalWorkers += m.workers;
      totalManDays += m.manDays;
      totalPayManDays += m.payManDays;
      totalOtHours += m.otTotalHours;
      totalOtCost += m.otCost;
      totalCost += m.totalCost;
      if (m.efficiencyPct !== null) {
        weightedEffNum += m.efficiencyPct * m.manDays;
        weightedEffDen += m.manDays;
        if (m.efficiencyPct >= 90) goodCount++;
        else lowCount++;
      }
      const tKey = (l.team && l.team.trim()) ? l.team.trim() : "Chưa rõ tổ đội";
      if (!byTeam[tKey]) byTeam[tKey] = { team: tKey, manDays: 0, payManDays: 0, otHours: 0, otCost: 0, cost: 0, effNum: 0, effDen: 0, entries: 0 };
      byTeam[tKey].manDays += m.manDays;
      byTeam[tKey].payManDays += m.payManDays;
      byTeam[tKey].otHours += m.otTotalHours;
      byTeam[tKey].otCost += m.otCost;
      byTeam[tKey].cost += m.totalCost;
      byTeam[tKey].entries++;
      if (m.efficiencyPct !== null) {
        byTeam[tKey].effNum += m.efficiencyPct * m.manDays;
        byTeam[tKey].effDen += m.manDays;
      }
    }
    const avgEff = weightedEffDen > 0 ? (weightedEffNum / weightedEffDen) : null;
    const teams = Object.values(byTeam).map((t) => ({
      team: t.team,
      manDays: t.manDays,
      payManDays: t.payManDays,
      otHours: t.otHours,
      otCost: t.otCost,
      cost: t.cost,
      entries: t.entries,
      avgEff: t.effDen > 0 ? (t.effNum / t.effDen) : null
    })).sort((a, b) => (b.avgEff ?? -1) - (a.avgEff ?? -1));
    return { count: items.length, totalWorkers, totalManDays, totalPayManDays, totalOtHours, totalOtCost, totalCost, avgEff, goodCount, lowCount, teams, items };
  }


  // =========================================================================
  // 11B. WORKER DIRECTORY, PHOTO ATTENDANCE (GROUP CROP) & VISUAL BOARD (v2.0.18)
  // =========================================================================
  let wdPendingAvatar = "";
  let paCurrentDate = "";
  let paCurrentShift = "in"; // 'in' | 'out'
  let paLoadedImage = null;
  let paDragState = null; // { startX, startY, curX, curY } in normalized [0..1] image coords

  function ensureAttendanceDay(dateStr) {
    const dk = dateStr || laborSelectedDate || todayIsoDate();
    if (!state.attendanceDays || typeof state.attendanceDays !== "object") state.attendanceDays = {};
    if (!state.attendanceDays[dk]) {
      state.attendanceDays[dk] = {
        inPhoto: "", inTime: "07:00", inTeam: "", inCrops: [],
        outPhoto: "", outTime: "17:00", outTeam: "", outCrops: [],
        records: {}
      };
    }
    const day = state.attendanceDays[dk];
    if (!Array.isArray(day.inCrops)) day.inCrops = [];
    if (!Array.isArray(day.outCrops)) day.outCrops = [];
    if (!day.records || typeof day.records !== "object") day.records = {};
    return day;
  }

  function parseTimeToMinutes(hhmm) {
    if (!hhmm || typeof hhmm !== "string") return null;
    const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function computeHoursFromInOut(inTime, outTime) {
    const mIn = parseTimeToMinutes(inTime);
    const mOut = parseTimeToMinutes(outTime);
    if (mIn === null || mOut === null) return null;
    let diff = mOut - mIn;
    if (diff <= 0) diff += 24 * 60;
    // Subtract 1h standard lunch break if shift spans >= 6 hours across midday
    let workHours = diff / 60;
    if (workHours >= 6) workHours -= 1;
    workHours = Math.max(0.5, Math.round(workHours * 2) / 2);
    const regHours = Math.min(8, workHours);
    const otHours = Math.max(0, Math.round((workHours - 8) * 2) / 2);
    return { regHours, otHours };
  }

  function calcWorkerDayPay(worker, rec) {
    if (!rec || rec.status === "absent") {
      return { regHours: 0, otHours: 0, otMult: 1.5, actualDays: 0, payDays: 0, payVnd: 0 };
    }
    const regHours = Math.max(0, Number(rec.regHours) || 0);
    const otHours = Math.max(0, Number(rec.otHours) || 0);
    const otMult = Math.max(0, (rec.otMultiplier !== undefined && rec.otMultiplier !== "" && isFinite(Number(rec.otMultiplier))) ? Number(rec.otMultiplier) : 1.5);
    const actualDays = (regHours + otHours) / 8;
    const payDays = (regHours + otHours * otMult) / 8;
    const wage = Math.max(0, Number(worker && worker.wagePerDay) || 450000);
    return { regHours, otHours, otMult, actualDays, payDays, payVnd: Math.round(payDays * wage) };
  }

  // --- Worker Directory Modal ---
  function updateWdAvatarPreview(dataUrl) {
    wdPendingAvatar = dataUrl || "";
    const img = $("wdAvatarPreview");
    const ph = $("wdAvatarPlaceholder");
    const clr = $("btnWdAvatarClear");
    if (wdPendingAvatar) {
      if (img) { img.src = wdPendingAvatar; img.style.display = "block"; }
      if (ph) ph.style.display = "none";
      if (clr) clr.style.display = "inline-block";
    } else {
      if (img) { img.removeAttribute("src"); img.style.display = "none"; }
      if (ph) ph.style.display = "flex";
      if (clr) clr.style.display = "none";
    }
  }

  function resetWorkerForm() {
    if ($("wdEditId")) $("wdEditId").value = "";
    if ($("wdNameInput")) $("wdNameInput").value = "";
    if ($("wdCodeInput")) $("wdCodeInput").value = "";
    if ($("wdTeamInput")) $("wdTeamInput").value = "";
    if ($("wdTradeInput")) $("wdTradeInput").value = "";
    if ($("wdWageInput")) $("wdWageInput").value = "450000";
    if ($("wdNoteInput")) $("wdNoteInput").value = "";
    if ($("wdAvatarInput")) $("wdAvatarInput").value = "";
    updateWdAvatarPreview("");
  }

  function loadWorkerIntoForm(workerId) {
    const w = (state.workerDirectory || []).find((x) => x.id === workerId);
    if (!w) return;
    if ($("wdEditId")) $("wdEditId").value = w.id;
    if ($("wdNameInput")) $("wdNameInput").value = w.name || "";
    if ($("wdCodeInput")) $("wdCodeInput").value = w.code || "";
    if ($("wdTeamInput")) $("wdTeamInput").value = w.team || "";
    if ($("wdTradeInput")) $("wdTradeInput").value = w.trade || "";
    if ($("wdWageInput")) $("wdWageInput").value = String(w.wagePerDay || 450000);
    if ($("wdNoteInput")) $("wdNoteInput").value = w.note || "";
    updateWdAvatarPreview(w.avatar || "");
    if ($("wdNameInput")) $("wdNameInput").focus();
  }

  function renderWorkerDirList() {
    const list = $("wdList");
    const badge = $("wdCountBadge");
    if (!list) return;
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    const q = ($("wdSearchInput") ? $("wdSearchInput").value : "").trim().toLowerCase();
    const filtered = state.workerDirectory.filter((w) => {
      if (!q) return true;
      const hay = [w.name, w.code, w.team, w.trade, w.note].join(" ").toLowerCase();
      return hay.includes(q);
    });
    if (badge) badge.textContent = filtered.length + " / " + state.workerDirectory.length + " công nhân";
    if (!filtered.length) {
      list.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:18px;color:#94a3b8;font-size:12px;">Chưa có công nhân nào trong danh bạ. Nhập ở trên hoặc tách trực tiếp từ ảnh chụp cả tổ!</div>';
      return;
    }
    list.innerHTML = filtered.map((w) => {
      const avHtml = w.avatar
        ? '<img class="att-avatar" src="' + w.avatar + '" data-wd-zoom="' + escapeHtml(w.id) + '" alt="' + escapeHtml(w.name) + '">'
        : '<div class="att-avatar" style="cursor:default;">👷</div>';
      return (
        '<div class="wd-card">' +
          avHtml +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml(w.name) + '</div>' +
            '<div style="font-size:11px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
              escapeHtml([w.team || "Chưa gán tổ", w.trade, w.code].filter(Boolean).join(" · ")) +
            '</div>' +
            '<div style="font-size:11px;color:#38bdf8;">' + formatVnd(w.wagePerDay || 450000) + '/công</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:4px;">' +
            '<button type="button" data-wd-edit="' + escapeHtml(w.id) + '" style="padding:3px 6px;font-size:11px;">✏️</button>' +
            '<button type="button" class="btn-danger" data-wd-del="' + escapeHtml(w.id) + '" style="padding:3px 6px;font-size:11px;">✕</button>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    list.querySelectorAll("[data-wd-zoom]").forEach((el) => {
      el.addEventListener("click", () => {
        const w = state.workerDirectory.find((x) => x.id === el.dataset.wdZoom);
        if (w && w.avatar) openPhotoViewer(w.avatar, "👷 " + w.name, [w.team, w.trade, w.code].filter(Boolean).join(" · "));
      });
    });
    list.querySelectorAll("[data-wd-edit]").forEach((btn) => {
      btn.addEventListener("click", () => loadWorkerIntoForm(btn.dataset.wdEdit));
    });
    list.querySelectorAll("[data-wd-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const w = state.workerDirectory.find((x) => x.id === btn.dataset.wdDel);
        if (!w) return;
        if (!window.confirm("Xóa công nhân \"" + w.name + "\" khỏi danh bạ?")) return;
        state.workerDirectory = state.workerDirectory.filter((x) => x.id !== w.id);
        markDirty();
        renderWorkerDirList();
        if (currentTab === "labor") renderLaborView();
        showToast("Đã xóa " + w.name + " khỏi danh bạ");
      });
    });
  }

  function openWorkerDirModal() {
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    resetWorkerForm();
    renderWorkerDirList();
    openModal("modalWorkerDir");
  }

  function saveWorkerFromForm() {
    const name = ($("wdNameInput") ? $("wdNameInput").value : "").trim();
    if (!name) {
      showToast("Vui lòng nhập Họ và tên công nhân");
      if ($("wdNameInput")) $("wdNameInput").focus();
      return;
    }
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    const editId = $("wdEditId") ? $("wdEditId").value.trim() : "";
    const payload = {
      id: editId || ("wk_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)),
      name,
      code: ($("wdCodeInput") ? $("wdCodeInput").value : "").trim(),
      team: ($("wdTeamInput") ? $("wdTeamInput").value : "").trim(),
      trade: ($("wdTradeInput") ? $("wdTradeInput").value : "").trim(),
      wagePerDay: Math.max(0, Number($("wdWageInput") ? $("wdWageInput").value : 450000) || 450000),
      avatar: wdPendingAvatar || "",
      note: ($("wdNoteInput") ? $("wdNoteInput").value : "").trim(),
      updatedAt: Date.now()
    };
    const idx = state.workerDirectory.findIndex((x) => x.id === payload.id);
    if (idx >= 0) state.workerDirectory[idx] = payload;
    else state.workerDirectory.unshift(payload);
    persistStateNow({ pushCloudNow: true });
    resetWorkerForm();
    renderWorkerDirList();
    if (currentTab === "labor") renderLaborView();
    if ($("modalPhotoAttendance") && $("modalPhotoAttendance").classList.contains("is-open")) {
      renderPaCropsList();
    }
    showToast(idx >= 0 ? ("Đã cập nhật " + name) : ("Đã thêm " + name + " vào danh bạ"));
  }

  function bulkImportWorkers() {
    const raw = ($("wdBulkInput") ? $("wdBulkInput").value : "").trim();
    if (!raw) { showToast("Chưa có dữ liệu danh sách để nhập"); return; }
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    let added = 0;
    lines.forEach((line, idx) => {
      const parts = line.split(/[|,\t]/).map((s) => s.trim());
      const name = parts[0];
      if (!name) return;
      const team = parts[1] || "";
      const trade = parts[2] || "";
      const wage = Math.max(0, Number(String(parts[3] || "450000").replace(/[^\d]/g, "")) || 450000);
      state.workerDirectory.push({
        id: "wk_" + Date.now() + "_" + idx + "_" + Math.random().toString(36).slice(2, 5),
        name, code: "", team, trade, wagePerDay: wage, avatar: "", note: "", updatedAt: Date.now()
      });
      added++;
    });
    if (added > 0) {
      markDirty();
      if ($("wdBulkInput")) $("wdBulkInput").value = "";
      if ($("wdBulkWrap")) $("wdBulkWrap").style.display = "none";
      renderWorkerDirList();
      if (currentTab === "labor") renderLaborView();
      showToast("Đã nhập nhanh " + added + " công nhân vào danh bạ!");
    }
  }

  // --- Group Photo Attendance & Person Cropping Modal ---
  function getActivePaShiftFields(day) {
    return paCurrentShift === "out"
      ? { photoKey: "outPhoto", timeKey: "outTime", teamKey: "outTeam", cropsKey: "outCrops", defaultTime: "17:00" }
      : { photoKey: "inPhoto", timeKey: "inTime", teamKey: "inTeam", cropsKey: "inCrops", defaultTime: "07:00" };
  }

  function loadPaImageToCanvas(dataUrl) {
    const cv = $("paCropCanvas");
    const hint = $("paEmptyHint");
    paLoadedImage = null;
    if (!cv) return;
    if (!dataUrl) {
      cv.width = 1;
      cv.height = 1;
      cv.style.display = "none";
      if (hint) hint.style.display = "flex";
      return;
    }
    const img = new Image();
    img.onload = () => {
      paLoadedImage = img;
      cv.width = img.naturalWidth || img.width || 800;
      cv.height = img.naturalHeight || img.height || 600;
      cv.style.display = "block";
      if (hint) hint.style.display = "none";
      drawPaCanvas();
    };
    img.src = dataUrl;
  }

  function drawPaCanvas() {
    const cv = $("paCropCanvas");
    if (!cv || !paLoadedImage) return;
    const ctx = cv.getContext("2d");
    const W = cv.width;
    const H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(paLoadedImage, 0, 0, W, H);

    const day = ensureAttendanceDay(paCurrentDate);
    const f = getActivePaShiftFields(day);
    const crops = day[f.cropsKey] || [];
    const lw = Math.max(2, Math.round(W / 320));
    const fs = Math.max(13, Math.round(W / 44));

    crops.forEach((cr, idx) => {
      if (!cr.box) return;
      const bx = cr.box.x * W;
      const by = cr.box.y * H;
      const bw = cr.box.w * W;
      const bh = cr.box.h * H;
      const wObj = cr.workerId ? (state.workerDirectory || []).find((x) => x.id === cr.workerId) : null;
      const col = wObj ? "#22c55e" : "#f59e0b";
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.strokeRect(bx, by, bw, bh);
      const tagText = "#" + (idx + 1) + (wObj ? (" " + wObj.name.split(" ").slice(-2).join(" ")) : " ?");
      ctx.font = "bold " + fs + "px sans-serif";
      const tw = ctx.measureText(tagText).width + 10;
      const th = fs + 8;
      const ty = by > th + 2 ? (by - th) : by;
      ctx.fillStyle = col;
      ctx.fillRect(bx, ty, tw, th);
      ctx.fillStyle = "#020617";
      ctx.fillText(tagText, bx + 5, ty + fs + 1);
      ctx.restore();
    });

    if (paDragState) {
      const x1 = Math.min(paDragState.startX, paDragState.curX) * W;
      const y1 = Math.min(paDragState.startY, paDragState.curY) * H;
      const bw = Math.abs(paDragState.curX - paDragState.startX) * W;
      const bh = Math.abs(paDragState.curY - paDragState.startY) * H;
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = lw;
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(x1, y1, bw, bh);
      ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
      ctx.fillRect(x1, y1, bw, bh);
      ctx.restore();
    }
  }

  function cropRegionFromPaImage(normBox) {
    if (!paLoadedImage) return "";
    const W = paLoadedImage.naturalWidth || paLoadedImage.width;
    const H = paLoadedImage.naturalHeight || paLoadedImage.height;
    const sx = Math.max(0, Math.round(normBox.x * W));
    const sy = Math.max(0, Math.round(normBox.y * H));
    const sw = Math.max(12, Math.min(W - sx, Math.round(normBox.w * W)));
    const sh = Math.max(12, Math.min(H - sy, Math.round(normBox.h * H)));
    const maxThumb = 160;
    const scale = Math.min(1, maxThumb / Math.max(sw, sh));
    const dw = Math.max(16, Math.round(sw * scale));
    const dh = Math.max(16, Math.round(sh * scale));
    const c = document.createElement("canvas");
    c.width = dw;
    c.height = dh;
    const ctx = c.getContext("2d");
    ctx.drawImage(paLoadedImage, sx, sy, sw, sh, 0, 0, dw, dh);
    return c.toDataURL("image/jpeg", 0.78);
  }

  function renderPaCropsList() {
    const list = $("paCropsList");
    const heading = $("paCropsHeading");
    if (!list) return;
    const day = ensureAttendanceDay(paCurrentDate);
    const f = getActivePaShiftFields(day);
    const crops = day[f.cropsKey] || [];
    if (heading) {
      const matched = crops.filter((c) => !!c.workerId).length;
      heading.textContent = "👤 Công nhân đã tách (" + crops.length + " · đã ghép " + matched + ")";
    }
    if (!crops.length) {
      list.innerHTML = '<div style="text-align:center;padding:18px;color:#94a3b8;font-size:12px;">Kéo khung trên ảnh cả tổ (hoặc bấm <b>✨ Tự tách khuôn mặt</b>) để trích xuất từng công nhân.</div>';
      return;
    }
    const workers = state.workerDirectory || [];
    list.innerHTML = crops.map((cr, idx) => {
      const matchedWorker = cr.workerId ? workers.find((w) => w.id === cr.workerId) : null;
      const opts = '<option value="">-- Chọn công nhân từ danh bạ --</option>' +
        workers.map((w) => '<option value="' + escapeHtml(w.id) + '"' + (cr.workerId === w.id ? " selected" : "") + '>' +
          escapeHtml(w.name + (w.team ? (" (" + w.team + ")") : "")) + '</option>').join("");
      const dirAvatarHtml = matchedWorker && matchedWorker.avatar
        ? '<img src="' + matchedWorker.avatar + '" data-pa-zoom-dir="' + escapeHtml(matchedWorker.id) + '" title="Ảnh danh bạ gốc" alt="Ảnh danh bạ">'
        : '<div style="width:46px;height:46px;border-radius:6px;background:#1e293b;border:1px dashed #475569;display:flex;align-items:center;justify-content:center;font-size:16px;" title="Chưa có ảnh danh bạ">' + (matchedWorker ? "👷" : "?") + '</div>';
      return (
        '<div class="pa-crop-item' + (matchedWorker ? " is-matched" : "") + '">' +
          '<div class="pa-crop-pair">' +
            '<img src="' + cr.thumb + '" data-pa-zoom-crop="' + escapeHtml(cr.id) + '" title="Ảnh tách từ ảnh tổ #' + (idx + 1) + '" alt="Tách #' + (idx + 1) + '">' +
            '<span style="color:#64748b;font-size:11px;">↔</span>' +
            dirAvatarHtml +
          '</div>' +
          '<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">' +
              '<strong style="font-size:11.5px;color:' + (matchedWorker ? "#4ade80" : "#fbbf24") + ';">#' + (idx + 1) + ' ' + (matchedWorker ? escapeHtml(matchedWorker.name) : "Chưa ghép tên") + '</strong>' +
              '<button type="button" class="btn-danger" data-pa-del="' + escapeHtml(cr.id) + '" style="padding:2px 6px;font-size:10.5px;">✕</button>' +
            '</div>' +
            '<select data-pa-match="' + escapeHtml(cr.id) + '" style="width:100%;font-size:11.5px;padding:4px 6px;">' + opts + '</select>' +
            (!matchedWorker
              ? '<button type="button" data-pa-quick-add="' + escapeHtml(cr.id) + '" style="padding:3px 6px;font-size:11px;align-self:flex-start;">➕ Lưu người này vào Danh bạ</button>'
              : '') +
          '</div>' +
        '</div>'
      );
    }).join("");

    list.querySelectorAll("[data-pa-zoom-crop]").forEach((img) => {
      img.addEventListener("click", () => {
        const cr = crops.find((c) => c.id === img.dataset.paZoomCrop);
        if (cr && cr.thumb) openPhotoViewer(cr.thumb, "📸 Ảnh tách từ ảnh tổ", paCurrentShift === "out" ? "Ca Tan ca" : "Ca Vào ca");
      });
    });
    list.querySelectorAll("[data-pa-zoom-dir]").forEach((img) => {
      img.addEventListener("click", () => {
        const w = (state.workerDirectory || []).find((x) => x.id === img.dataset.paZoomDir);
        if (w && w.avatar) openPhotoViewer(w.avatar, "👷 " + w.name, "Ảnh chân dung danh bạ");
      });
    });
    list.querySelectorAll("[data-pa-match]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const cr = crops.find((c) => c.id === sel.dataset.paMatch);
        if (!cr) return;
        cr.workerId = sel.value || "";
        markDirty();
        renderPaCropsList();
        drawPaCanvas();
      });
    });
    list.querySelectorAll("[data-pa-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        day[f.cropsKey] = crops.filter((c) => c.id !== btn.dataset.paDel);
        markDirty();
        renderPaCropsList();
        drawPaCanvas();
      });
    });
    list.querySelectorAll("[data-pa-quick-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cr = crops.find((c) => c.id === btn.dataset.paQuickAdd);
        if (!cr) return;
        const name = window.prompt("Nhập Họ và tên công nhân mới (sẽ lấy ảnh tách này làm ảnh chân dung danh bạ):");
        if (!name || !name.trim()) return;
        const defaultTeam = ($("paTeamInput") ? $("paTeamInput").value.trim() : "") || "";
        const nw = {
          id: "wk_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
          name: name.trim(),
          code: "",
          team: defaultTeam,
          trade: "",
          wagePerDay: 450000,
          avatar: cr.thumb || "",
          note: "Tạo từ ảnh chấm công ngày " + paCurrentDate,
          updatedAt: Date.now()
        };
        if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
        state.workerDirectory.unshift(nw);
        cr.workerId = nw.id;
        markDirty();
        renderPaCropsList();
        drawPaCanvas();
        showToast("Đã thêm " + nw.name + " vào Danh bạ & ghép tự động!");
      });
    });
  }

  function setPaShift(shift) {
    paCurrentShift = shift === "out" ? "out" : "in";
    if ($("btnPaShiftIn")) $("btnPaShiftIn").classList.toggle("is-active", paCurrentShift === "in");
    if ($("btnPaShiftOut")) $("btnPaShiftOut").classList.toggle("is-active", paCurrentShift === "out");
    const day = ensureAttendanceDay(paCurrentDate);
    const f = getActivePaShiftFields(day);
    if ($("paTimeInput")) $("paTimeInput").value = day[f.timeKey] || f.defaultTime;
    if ($("paTeamInput")) $("paTeamInput").value = day[f.teamKey] || "";
    loadPaImageToCanvas(day[f.photoKey] || "");
    renderPaCropsList();
  }

  function openPhotoAttendanceModal(shift, dateStr) {
    paCurrentDate = dateStr || laborSelectedDate || todayIsoDate();
    if ($("paDateInput")) $("paDateInput").value = paCurrentDate;
    setPaShift(shift || "in");
    openModal("modalPhotoAttendance");
  }

  async function handlePaPhotoUpload(file) {
    if (!file) return;
    try {
      let dataUrl = await compressImageFileToDataUrl(file, 1024, 0.72);
      if (!$("chkPaWatermark") || $("chkPaWatermark").checked) {
        const wmShift = paCurrentShift === "out" ? "TAN CA" : "VÀO CA";
        const wmTime = ($("paTimeInput") && $("paTimeInput").value) || (paCurrentShift === "out" ? "17:00" : "07:00");
        const wmTeam = ($("paTeamInput") && $("paTeamInput").value.trim()) || "";
        dataUrl = await stampWatermarkOnDataUrl(dataUrl, "HORIZON · " + paCurrentDate + " " + wmTime + " · " + wmShift + (wmTeam ? (" · " + wmTeam) : ""));
      }
      const day = ensureAttendanceDay(paCurrentDate);
      const f = getActivePaShiftFields(day);
      day[f.photoKey] = dataUrl;
      day[f.timeKey] = ($("paTimeInput") && $("paTimeInput").value) || f.defaultTime;
      day[f.teamKey] = ($("paTeamInput") && $("paTeamInput").value.trim()) || "";
      markDirty();
      loadPaImageToCanvas(dataUrl);
      renderPaCropsList();
      showToast("Đã tải ảnh " + (paCurrentShift === "out" ? "Tan ca" : "Vào ca") + " — kéo khung quanh từng người để tách!");
    } catch (err) {
      showToast("Không đọc được file ảnh: " + (err && err.message ? err.message : err));
    }
  }

  async function autoDetectFacesInPaPhoto() {
    if (!paLoadedImage) {
      showToast("Hãy chụp hoặc tải ảnh cả tổ trước");
      return;
    }
    if (typeof window.FaceDetector !== "function") {
      showToast("Trình duyệt chưa bật FaceDetector — hãy kéo tay khung quanh từng công nhân trên ảnh!");
      return;
    }
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 30 });
      const faces = await detector.detect(paLoadedImage);
      if (!faces || !faces.length) {
        showToast("Không nhận diện tự động được khuôn mặt (do mũ bảo hộ/góc xa) — hãy kéo khung thủ công!");
        return;
      }
      const W = paLoadedImage.naturalWidth || paLoadedImage.width;
      const H = paLoadedImage.naturalHeight || paLoadedImage.height;
      const day = ensureAttendanceDay(paCurrentDate);
      const f = getActivePaShiftFields(day);
      let added = 0;
      faces.forEach((fc, idx) => {
        const bb = fc.boundingBox;
        if (!bb) return;
        const padX = bb.width * 0.25;
        const padY = bb.height * 0.3;
        const x = Math.max(0, (bb.x - padX) / W);
        const y = Math.max(0, (bb.y - padY) / H);
        const w = Math.min(1 - x, (bb.width + padX * 2) / W);
        const h = Math.min(1 - y, (bb.height + padY * 2) / H);
        const box = { x, y, w, h };
        const thumb = cropRegionFromPaImage(box);
        day[f.cropsKey].push({
          id: "cr_" + Date.now() + "_" + idx,
          box, thumb, workerId: "", label: ""
        });
        added++;
      });
      markDirty();
      renderPaCropsList();
      drawPaCanvas();
      showToast("Đã tự động tách " + added + " khuôn mặt! Hãy chọn tên công nhân tương ứng.");
    } catch (_) {
      showToast("Tự tách khuôn mặt không khả dụng trên thiết bị này — hãy kéo tay khung quanh từng người!");
    }
  }

  function applyPhotoAttendanceToDay() {
    const day = ensureAttendanceDay(paCurrentDate);
    const f = getActivePaShiftFields(day);
    day[f.timeKey] = ($("paTimeInput") && $("paTimeInput").value) || f.defaultTime;
    day[f.teamKey] = ($("paTeamInput") && $("paTeamInput").value.trim()) || "";

    let applied = 0;
    let autoCreated = 0;
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    const applyShiftCrops = (crops, isOut, shiftTime) => {
      (crops || []).forEach((cr, crIdx) => {
        if (!cr.workerId) {
          // Auto-create worker in directory so saving cropped group photos ALWAYS updates the table immediately (v2.0.25)
          const newId = "wk_" + Date.now() + "_" + crIdx + "_" + Math.random().toString(36).slice(2, 5);
          const autoName = "Công nhân #" + (state.workerDirectory.length + 1);
          state.workerDirectory.unshift({
            id: newId,
            name: autoName,
            code: "",
            team: day[f.teamKey] || "",
            trade: "Công nhật",
            wagePerDay: 450000,
            avatar: cr.thumb || "",
            note: "Tạo tự động từ ảnh chấm công " + paCurrentDate,
            updatedAt: Date.now()
          });
          cr.workerId = newId;
          autoCreated++;
        }
        const existing = day.records[cr.workerId] || {
          workerId: cr.workerId, inTime: "", outTime: "",
          inCropThumb: "", outCropThumb: "",
          regHours: 8, otHours: 0, otMultiplier: 1.5, status: "present", note: ""
        };
        if (isOut) {
          existing.outTime = shiftTime || day.outTime || "17:00";
          if (cr.thumb) existing.outCropThumb = cr.thumb;
        } else {
          existing.inTime = shiftTime || day.inTime || "07:00";
          if (cr.thumb) existing.inCropThumb = cr.thumb;
        }
        existing.status = "present";
        if (existing.inTime && existing.outTime) {
          const calc = computeHoursFromInOut(existing.inTime, existing.outTime);
          if (calc) {
            existing.regHours = calc.regHours;
            existing.otHours = calc.otHours;
          }
        } else if (!existing.regHours) {
          existing.regHours = 8;
        }
        day.records[cr.workerId] = existing;
        applied++;
      });
    };

    applyShiftCrops(day.inCrops, false, day.inTime);
    applyShiftCrops(day.outCrops, true, day.outTime);

    laborSelectedDate = paCurrentDate;
    if ($("laborTeamFilter") && $("laborTeamFilter").value !== "all") {
      const fTeam = $("laborTeamFilter").value;
      if (day[f.teamKey] && day[f.teamKey] !== fTeam) $("laborTeamFilter").value = "all";
    }
    persistStateNow({ pushCloudNow: true });
    closeModal("modalPhotoAttendance");
    renderLaborView();
    showToast(applied > 0
      ? ("Đã cập nhật bảng chấm công ngày " + paCurrentDate + " (" + applied + " lượt ảnh đã ghép)!")
      : "Đã lưu ảnh chụp cả tổ (chưa có khung nào được ghép tên công nhân)");
  }

  // --- Visual Detailed Attendance Board inside #viewLabor ---
  function buildAttendanceZaloSummary(dateStr) {
    const dk = dateStr || laborSelectedDate || todayIsoDate();
    const day = ensureAttendanceDay(dk);
    const workers = state.workerDirectory || [];
    const lines = ["📋 BẢNG CHẤM CÔNG CHI TIẾT NGÀY " + dk];
    if (state.pdfName) lines.push("📄 Dự án: " + state.pdfName);
    lines.push("📷 Ảnh Vào ca: " + (day.inPhoto ? ("Có (" + (day.inTime || "07:00") + ")") : "Chưa chụp") +
      " | Ảnh Tan ca: " + (day.outPhoto ? ("Có (" + (day.outTime || "17:00") + ")") : "Chưa chụp"));
    lines.push("--------------------------------");
    let presentCnt = 0, absentCnt = 0, totalPayDays = 0, totalOtH = 0, totalPay = 0;
    workers.forEach((w, idx) => {
      const rec = day.records[w.id];
      if (!rec || rec.status === "absent") {
        absentCnt++;
        return;
      }
      presentCnt++;
      const p = calcWorkerDayPay(w, rec);
      totalPayDays += p.payDays;
      totalOtH += p.otHours;
      totalPay += p.payVnd;
      const tStr = (rec.inTime || "--:--") + "–" + (rec.outTime || "--:--");
      const otStr = p.otHours > 0 ? (" + " + formatNum(p.otHours, 1) + "h OT×" + p.otMult) : "";
      lines.push((idx + 1) + ". " + w.name + (w.team ? (" [" + w.team + "]") : "") + ": " + tStr +
        " | " + formatNum(p.regHours, 1) + "h" + otStr + " = " + formatNum(p.payDays, 2) + " công (" + formatVnd(p.payVnd) + ")");
    });
    lines.push("--------------------------------");
    lines.push("✅ Có mặt: " + presentCnt + " | Vắng: " + absentCnt + " | Tổng công quy lương: " + formatNum(totalPayDays, 2) + " công" +
      (totalOtH > 0 ? (" (gồm " + formatNum(totalOtH, 1) + "h OT)") : "") + " | Tổng tiền: " + formatVnd(totalPay));
    return lines.join("\n");
  }

  function exportAttendanceCsv(dateStr) {
    const dk = dateStr || laborSelectedDate || todayIsoDate();
    const day = ensureAttendanceDay(dk);
    const workers = state.workerDirectory || [];
    if (!workers.length) { showToast("Danh bạ công nhân đang trống"); return; }
    const esc = (v) => '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"';
    const header = ["Ngày", "Họ tên", "Mã CN", "Tổ đội", "Nghề", "Trạng thái", "Giờ vào", "Giờ ra", "Giờ thường", "Giờ OT", "Hệ số OT", "Công thực", "Công quy lương", "Đơn giá/công", "Thành tiền (đ)"];
    const rows = [header.map(esc).join(",")];
    workers.forEach((w) => {
      const rec = day.records[w.id];
      const isPresent = rec && rec.status !== "absent";
      const p = calcWorkerDayPay(w, rec);
      rows.push([
        dk, w.name, w.code || "", w.team || "", w.trade || "",
        isPresent ? "Có mặt" : "Vắng",
        isPresent ? (rec.inTime || "") : "",
        isPresent ? (rec.outTime || "") : "",
        p.regHours, p.otHours, p.otMult,
        p.actualDays.toFixed(2), p.payDays.toFixed(2),
        w.wagePerDay || 450000, p.payVnd
      ].map(esc).join(","));
    });
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    deliverFileToUser(blob, "Horizon_ChamCongChiTiet_" + dk + ".csv", "text/csv");
  }

  function pushAttendanceToLaborLog(dateStr) {
    const dk = dateStr || laborSelectedDate || todayIsoDate();
    const day = ensureAttendanceDay(dk);
    const teamFilter = $("laborTeamFilter") ? $("laborTeamFilter").value : "all";
    const workers = (state.workerDirectory || []).filter((w) => {
      if (teamFilter === "all") return true;
      return ((w.team && w.team.trim()) ? w.team.trim() : "Chưa rõ tổ đội") === teamFilter;
    });
    const present = workers.filter((w) => day.records[w.id] && day.records[w.id].status !== "absent");
    if (!present.length) {
      showToast("Chưa có công nhân nào được chấm Có mặt trong ngày " + dk);
      return;
    }
    let sumRegH = 0, otWorkerCnt = 0, sumOtH = 0, sumOtMult = 0, sumWage = 0;
    const teamSet = new Set();
    present.forEach((w) => {
      const r = day.records[w.id];
      sumRegH += Math.max(0, Number(r.regHours) || 0);
      if ((Number(r.otHours) || 0) > 0) {
        otWorkerCnt++;
        sumOtH += Number(r.otHours) || 0;
        sumOtMult += Number(r.otMultiplier) || 1.5;
      }
      sumWage += Math.max(0, Number(w.wagePerDay) || 450000);
      if (w.team) teamSet.add(w.team);
    });
    openLaborModal(null);
    if ($("laborItemDateInput")) $("laborItemDateInput").value = dk;
    if ($("laborTeamInput")) $("laborTeamInput").value = teamFilter !== "all" ? teamFilter : Array.from(teamSet).join(", ");
    if ($("laborWorkersInput")) $("laborWorkersInput").value = String(present.length);
    if ($("laborHoursInput")) $("laborHoursInput").value = String(Math.round((sumRegH / present.length) * 10) / 10);
    if ($("laborOtWorkersInput")) $("laborOtWorkersInput").value = String(otWorkerCnt);
    if ($("laborOtHoursInput")) $("laborOtHoursInput").value = otWorkerCnt > 0 ? String(Math.round((sumOtH / otWorkerCnt) * 10) / 10) : "0";
    if ($("laborOtMultInput")) $("laborOtMultInput").value = otWorkerCnt > 0 ? String(Math.round((sumOtMult / otWorkerCnt) * 100) / 100) : "1.5";
    if ($("laborWageInput")) $("laborWageInput").value = String(Math.round(sumWage / present.length));
    if ($("laborNoteInput")) $("laborNoteInput").value = "Đẩy tự động từ bảng chấm công chi tiết (" + present.length + " CN: " + present.map((w) => w.name).join(", ") + ")";
    updateLaborLivePreview();
    showToast("Đã nạp " + present.length + " công nhân vào phiếu năng suất — hãy nhập khối lượng hoàn thành!");
  }

  function renderAttendanceBoard() {
    const board = $("laborAttendanceBoard");
    if (!board) return;
    if (!Array.isArray(state.workerDirectory)) state.workerDirectory = [];
    const dk = laborSelectedDate || todayIsoDate();
    const day = ensureAttendanceDay(dk);
    const teamFilter = $("laborTeamFilter") ? $("laborTeamFilter").value : "all";
    const visibleWorkers = state.workerDirectory.filter((w) => {
      if (teamFilter === "all") return true;
      return ((w.team && w.team.trim()) ? w.team.trim() : "Chưa rõ tổ đội") === teamFilter;
    });

    let presentCnt = 0, absentCnt = 0, totalPayDays = 0, totalOtH = 0, totalPayVnd = 0;
    visibleWorkers.forEach((w) => {
      const rec = day.records[w.id];
      if (rec && rec.status !== "absent") {
        presentCnt++;
        const p = calcWorkerDayPay(w, rec);
        totalPayDays += p.payDays;
        totalOtH += p.otHours;
        totalPayVnd += p.payVnd;
      } else {
        absentCnt++;
      }
    });

    const inThumbHtml = day.inPhoto
      ? '<img class="att-shift-thumb" src="' + day.inPhoto + '" id="attZoomInPhoto" alt="Ảnh Vào ca">'
      : '<div class="att-shift-thumb" style="display:flex;align-items:center;justify-content:center;font-size:22px;cursor:pointer;" id="attPickInPhoto">🌅</div>';
    const outThumbHtml = day.outPhoto
      ? '<img class="att-shift-thumb" src="' + day.outPhoto + '" id="attZoomOutPhoto" alt="Ảnh Tan ca">'
      : '<div class="att-shift-thumb" style="display:flex;align-items:center;justify-content:center;font-size:22px;cursor:pointer;" id="attPickOutPhoto">🌇</div>';

    let tableHtml = "";
    if (!visibleWorkers.length) {
      tableHtml =
        '<div style="text-align:center;padding:18px 10px;color:#94a3b8;font-size:12px;border:1px dashed #334155;border-radius:8px;">' +
          'Chưa có công nhân nào trong Danh bạ. Bấm <b>👥 Danh bạ CN</b> để thêm danh sách + ảnh chân dung, hoặc bấm <b>📷 Chấm công ảnh</b> để tải ảnh cả tổ và tách người trực tiếp.' +
        '</div>';
    } else {
      tableHtml =
        '<div class="att-table-wrap"><table class="att-table">' +
          '<thead><tr>' +
            '<th>Công nhân (Danh bạ)</th>' +
            '<th>Ảnh Vào ca</th>' +
            '<th>Ảnh Tan ca</th>' +
            '<th>Giờ vào – ra</th>' +
            '<th>Giờ công &amp; Tăng ca</th>' +
            '<th>Quy công / Tiền công</th>' +
            '<th>Chấm nhanh</th>' +
          '</tr></thead><tbody>' +
          visibleWorkers.map((w) => {
            const rec = day.records[w.id];
            const isPresent = !!(rec && rec.status !== "absent");
            const p = calcWorkerDayPay(w, rec);
            const avHtml = w.avatar
              ? '<img class="att-avatar" src="' + w.avatar + '" data-att-zoom-av="' + escapeHtml(w.id) + '" alt="' + escapeHtml(w.name) + '">'
              : '<div class="att-avatar" style="cursor:default;">👷</div>';
            const inCropHtml = isPresent && rec.inCropThumb
              ? '<img class="att-crop-thumb" src="' + rec.inCropThumb + '" data-att-zoom-in="' + escapeHtml(w.id) + '" alt="Vào ca">'
              : '<span style="color:#64748b;font-size:11px;">' + (isPresent ? "Thủ công" : "—") + '</span>';
            const outCropHtml = isPresent && rec.outCropThumb
              ? '<img class="att-crop-thumb" src="' + rec.outCropThumb + '" data-att-zoom-out="' + escapeHtml(w.id) + '" alt="Tan ca">'
              : '<span style="color:#64748b;font-size:11px;">' + (isPresent ? (rec.outTime ? "Thủ công" : "Chưa ra") : "—") + '</span>';
            const timeHtml = isPresent
              ? ('<div style="display:flex;gap:4px;align-items:center;">' +
                  '<input type="time" data-att-in="' + escapeHtml(w.id) + '" value="' + escapeHtml(rec.inTime || "07:00") + '" style="width:82px;padding:3px 4px;font-size:11px;">' +
                  '<span style="color:#64748b;">–</span>' +
                  '<input type="time" data-att-out="' + escapeHtml(w.id) + '" value="' + escapeHtml(rec.outTime || "") + '" style="width:82px;padding:3px 4px;font-size:11px;">' +
                '</div>')
              : '<span style="color:#ef4444;font-size:11.5px;font-weight:600;">Vắng / Chưa chấm</span>';
            const hoursHtml = isPresent
              ? ('<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">' +
                  '<input type="number" min="0" max="24" step="0.5" data-att-reg="' + escapeHtml(w.id) + '" value="' + p.regHours + '" title="Giờ hành chính" style="width:52px;padding:3px 4px;font-size:11px;">h' +
                  '<span style="color:#64748b;">+</span>' +
                  '<input type="number" min="0" max="16" step="0.5" data-att-ot="' + escapeHtml(w.id) + '" value="' + p.otHours + '" title="Giờ tăng ca (OT)" style="width:50px;padding:3px 4px;font-size:11px;">h OT' +
                  '<span style="color:#64748b;">×</span>' +
                  '<input type="number" min="0" max="5" step="0.1" data-att-mult="' + escapeHtml(w.id) + '" value="' + p.otMult + '" title="Hệ số tăng ca" style="width:48px;padding:3px 4px;font-size:11px;">' +
                '</div>')
              : '<span style="color:#64748b;">—</span>';
            const payHtml = isPresent
              ? ('<strong style="color:#4ade80;">' + formatNum(p.payDays, 2) + ' công</strong><br><small style="color:#cbd5e1;">' + formatVnd(p.payVnd) + '</small>')
              : '<span style="color:#64748b;">0 công</span>';
            return (
              '<tr' + (!isPresent ? ' style="opacity:0.68;"' : '') + '>' +
                '<td><div class="att-worker-cell">' + avHtml +
                  '<div><strong>' + escapeHtml(w.name) + '</strong><br><small style="color:#94a3b8;">' +
                    escapeHtml([w.team || "Chưa gán tổ", w.trade].filter(Boolean).join(" · ")) +
                  '</small></div></div></td>' +
                '<td>' + inCropHtml + '</td>' +
                '<td>' + outCropHtml + '</td>' +
                '<td>' + timeHtml + '</td>' +
                '<td>' + hoursHtml + '</td>' +
                '<td>' + payHtml + '</td>' +
                '<td><div class="att-quick-btns">' +
                  '<button type="button" data-att-q8="' + escapeHtml(w.id) + '" title="Chấm đủ 1 công (8h)">✓ 8h</button>' +
                  '<button type="button" data-att-q4="' + escapeHtml(w.id) + '" title="Chấm nửa công (4h)">½ 4h</button>' +
                  '<button type="button" data-att-qot="' + escapeHtml(w.id) + '" title="Cộng thêm 2h tăng ca">🌙 +2h</button>' +
                  '<button type="button" class="btn-danger" data-att-qabs="' + escapeHtml(w.id) + '" title="Đánh dấu vắng">✕</button>' +
                '</div></td>' +
              '</tr>'
            );
          }).join("") +
          '</tbody></table></div>';
    }

    board.innerHTML =
      '<div class="att-board-head">' +
        '<div>' +
          '<strong style="font-size:13px;">📸 Bảng chấm công chi tiết theo công nhân — Ngày ' + escapeHtml(dk) + '</strong>' +
          (day.locked ? ' <span class="att-locked-badge">🔒 Đã chốt' + (day.lockedBy ? (" bởi " + escapeHtml(day.lockedBy)) : "") + '</span>' : "") +
          '' +
          '<div style="font-size:11.5px;color:#94a3b8;margin-top:2px;">' +
            'Có mặt: <strong style="color:#4ade80;">' + presentCnt + '</strong> · Vắng: <strong style="color:#f87171;">' + absentCnt + '</strong>' +
            ' · Quy lương: <strong style="color:#38bdf8;">' + formatNum(totalPayDays, 2) + ' công</strong>' +
            (totalOtH > 0 ? (' (🌙 ' + formatNum(totalOtH, 1) + 'h OT)') : '') +
            ' · Tiền công: <strong style="color:#fbbf24;">' + formatVnd(totalPayVnd) + '</strong>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:5px;flex-wrap:wrap;">' +
          '<button type="button" id="btnAttLockDay" title="Chốt & khóa chấm công ngày này (chỉ Admin / Nhân sự)">' + (day.locked ? "🔒 Đã khóa công" : "🔓 Chốt khóa ngày") + '</button>' +
          '<button type="button" id="btnAttOpenMonthly" title="Mở bảng tổng hợp chấm công theo tháng (ma trận 31 ngày)">📅 Bảng tháng</button>' +
          '<button type="button" id="btnAttPushToLabor" title="Tổng hợp số công nhân & giờ công hôm nay sang phiếu đánh giá hiệu suất">🔄 Đẩy sang phiếu năng suất</button>' +
          '<button type="button" id="btnAttCopyZalo">📋 Copy Zalo chấm công</button>' +
          '<button type="button" id="btnAttExportCsv">⬇️ CSV chi tiết</button>' +
        '</div>' +
      '</div>' +
      '<div class="att-shift-photos">' +
        '<div class="att-shift-box">' +
          inThumbHtml +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-weight:600;font-size:12px;">🌅 Ảnh Vào ca (' + escapeHtml(day.inTime || "07:00") + ')</div>' +
            '<div style="font-size:11px;color:#94a3b8;">Đã tách: ' + day.inCrops.length + ' người · Ghép tên: ' + day.inCrops.filter((c) => c.workerId).length + '</div>' +
            '<button type="button" id="btnAttOpenIn" style="margin-top:4px;padding:3px 8px;font-size:11px;">📸 Chụp / Tách ảnh Vào ca</button>' +
          '</div>' +
        '</div>' +
        '<div class="att-shift-box">' +
          outThumbHtml +
          '<div style="flex:1;min-width:0;">' +
            '<div style="font-weight:600;font-size:12px;">🌇 Ảnh Tan ca (' + escapeHtml(day.outTime || "17:00") + ')</div>' +
            '<div style="font-size:11px;color:#94a3b8;">Đã tách: ' + day.outCrops.length + ' người · Ghép tên: ' + day.outCrops.filter((c) => c.workerId).length + '</div>' +
            '<button type="button" id="btnAttOpenOut" style="margin-top:4px;padding:3px 8px;font-size:11px;">📸 Chụp / Tách ảnh Tan ca</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      tableHtml;

    // Bind board events
    if ($("btnAttOpenIn")) $("btnAttOpenIn").addEventListener("click", () => openPhotoAttendanceModal("in", dk));
    if ($("btnAttOpenOut")) $("btnAttOpenOut").addEventListener("click", () => openPhotoAttendanceModal("out", dk));
    if ($("attPickInPhoto")) $("attPickInPhoto").addEventListener("click", () => openPhotoAttendanceModal("in", dk));
    if ($("attPickOutPhoto")) $("attPickOutPhoto").addEventListener("click", () => openPhotoAttendanceModal("out", dk));
    if ($("attZoomInPhoto")) $("attZoomInPhoto").addEventListener("click", () => openPhotoViewer(day.inPhoto, "🌅 Ảnh Vào ca — " + dk, "Giờ: " + (day.inTime || "07:00") + (day.inTeam ? (" · " + day.inTeam) : "")));
    if ($("attZoomOutPhoto")) $("attZoomOutPhoto").addEventListener("click", () => openPhotoViewer(day.outPhoto, "🌇 Ảnh Tan ca — " + dk, "Giờ: " + (day.outTime || "17:00") + (day.outTeam ? (" · " + day.outTeam) : "")));
    if ($("btnAttLockDay")) $("btnAttLockDay").addEventListener("click", () => {
      if (!requirePerm("lock_attendance", "chốt/mở khóa bảng chấm công ngày")) return;
      day.locked = !day.locked;
      day.lockedBy = day.locked ? (roleCfg.operatorName || getRoleMeta(roleCfg.role).name) : "";
      day.lockedAt = day.locked ? Date.now() : 0;
      persistStateNow({ pushCloudNow: true });
      renderLaborView();
      showToast(day.locked ? ("🔒 Đã chốt & khóa bảng chấm công ngày " + dk) : ("🔓 Đã mở khóa bảng chấm công ngày " + dk));
    });
    if ($("btnAttOpenMonthly")) $("btnAttOpenMonthly").addEventListener("click", () => openMonthlyAttendanceModal(dk.slice(0, 7)));
    if ($("btnAttPushToLabor")) $("btnAttPushToLabor").addEventListener("click", () => pushAttendanceToLaborLog(dk));
    if ($("btnAttCopyZalo")) $("btnAttCopyZalo").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(buildAttendanceZaloSummary(dk)); showToast("Đã copy bảng chấm công Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnAttExportCsv")) $("btnAttExportCsv").addEventListener("click", () => exportAttendanceCsv(dk));

    if (day.locked) {
      board.querySelectorAll("input, [data-att-q8], [data-att-q4], [data-att-qot], [data-att-qabs]").forEach((el) => {
        el.disabled = true;
        el.classList.add("is-perm-locked");
      });
    }
    const ensureRec = (wid) => {
      if (!day.records[wid]) {
        day.records[wid] = {
          workerId: wid, inTime: day.inTime || "07:00", outTime: day.outTime || "17:00",
          inCropThumb: "", outCropThumb: "", regHours: 8, otHours: 0, otMultiplier: 1.5, status: "present", note: ""
        };
      }
      return day.records[wid];
    };

    board.querySelectorAll("[data-att-zoom-av]").forEach((img) => {
      img.addEventListener("click", () => {
        const w = state.workerDirectory.find((x) => x.id === img.dataset.attZoomAv);
        if (w && w.avatar) openPhotoViewer(w.avatar, "👷 " + w.name, "Ảnh chân dung danh bạ");
      });
    });
    board.querySelectorAll("[data-att-zoom-in]").forEach((img) => {
      img.addEventListener("click", () => {
        const w = state.workerDirectory.find((x) => x.id === img.dataset.attZoomIn);
        const r = day.records[img.dataset.attZoomIn];
        if (r && r.inCropThumb) openPhotoViewer(r.inCropThumb, "🌅 Vào ca — " + (w ? w.name : ""), "Ngày " + dk + " · " + (r.inTime || ""));
      });
    });
    board.querySelectorAll("[data-att-zoom-out]").forEach((img) => {
      img.addEventListener("click", () => {
        const w = state.workerDirectory.find((x) => x.id === img.dataset.attZoomOut);
        const r = day.records[img.dataset.attZoomOut];
        if (r && r.outCropThumb) openPhotoViewer(r.outCropThumb, "🌇 Tan ca — " + (w ? w.name : ""), "Ngày " + dk + " · " + (r.outTime || ""));
      });
    });
    board.querySelectorAll("[data-att-q8]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = ensureRec(btn.dataset.attQ8);
        r.status = "present"; r.regHours = 8; r.otHours = 0;
        if (!r.inTime) r.inTime = day.inTime || "07:00";
        if (!r.outTime) r.outTime = "16:00";
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-q4]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = ensureRec(btn.dataset.attQ4);
        r.status = "present"; r.regHours = 4; r.otHours = 0;
        if (!r.inTime) r.inTime = day.inTime || "07:00";
        r.outTime = "11:00";
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-qot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = ensureRec(btn.dataset.attQot);
        r.status = "present";
        if (!r.regHours) r.regHours = 8;
        r.otHours = Math.min(16, (Number(r.otHours) || 0) + 2);
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-qabs]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = ensureRec(btn.dataset.attQabs);
        r.status = "absent"; r.regHours = 0; r.otHours = 0;
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-in]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const r = ensureRec(inp.dataset.attIn);
        r.inTime = inp.value;
        const calc = computeHoursFromInOut(r.inTime, r.outTime);
        if (calc) { r.regHours = calc.regHours; r.otHours = calc.otHours; }
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-out]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const r = ensureRec(inp.dataset.attOut);
        r.outTime = inp.value;
        const calc = computeHoursFromInOut(r.inTime, r.outTime);
        if (calc) { r.regHours = calc.regHours; r.otHours = calc.otHours; }
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-reg]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const r = ensureRec(inp.dataset.attReg);
        r.regHours = Math.max(0, Math.min(24, Number(inp.value) || 0));
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-ot]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const r = ensureRec(inp.dataset.attOt);
        r.otHours = Math.max(0, Math.min(16, Number(inp.value) || 0));
        markDirty(); renderAttendanceBoard();
      });
    });
    board.querySelectorAll("[data-att-mult]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const r = ensureRec(inp.dataset.attMult);
        r.otMultiplier = Math.max(0, Number(inp.value) || 1.5);
        markDirty(); renderAttendanceBoard();
      });
    });
  }


  // =========================================================================
  // 11C. MONTHLY ATTENDANCE SUMMARY & PAYROLL MATRIX (v2.0.19)
  // =========================================================================
  let maSelectedMonth = ""; // "YYYY-MM"

  function getMonthDaysCount(ym) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})$/);
    if (!m) return 31;
    return new Date(Number(m[1]), Number(m[2]), 0).getDate();
  }

  function shiftYearMonth(ym, deltaMonths) {
    const m = String(ym || "").match(/^(\d{4})-(\d{2})$/);
    const now = new Date();
    const y = m ? Number(m[1]) : now.getFullYear();
    const mo = m ? (Number(m[2]) - 1) : now.getMonth();
    const d = new Date(y, mo + deltaMonths, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }

  function computeMonthlyAttendanceData(ym, teamFilter) {
    const monthKey = (ym && /^\d{4}-\d{2}$/.test(ym)) ? ym : (laborSelectedDate || todayIsoDate()).slice(0, 7);
    const daysInMonth = getMonthDaysCount(monthKey);
    const [yrNum, moNum] = monthKey.split("-").map(Number);
    const daysMeta = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, "0");
      const iso = monthKey + "-" + dd;
      const dow = new Date(yrNum, moNum - 1, d).getDay(); // 0=Sun, 6=Sat
      const dowLabel = dow === 0 ? "CN" : ("T" + (dow + 1));
      daysMeta.push({ d, dd, iso, dow, dowLabel, isWknd: dow === 0 || dow === 6 });
    }

    const workers = (state.workerDirectory || []).filter((w) => {
      if (!teamFilter || teamFilter === "all") return true;
      return ((w.team && w.team.trim()) ? w.team.trim() : "Chưa rõ tổ đội") === teamFilter;
    });

    const attMap = (state.attendanceDays && typeof state.attendanceDays === "object") ? state.attendanceDays : {};
    const dailyHeadcount = new Array(daysInMonth).fill(0);
    let grandRegDays = 0, grandOtHours = 0, grandPayDays = 0, grandPayVnd = 0, grandAdvance = 0, grandBonusPenalty = 0, grandNetPay = 0, activeWorkers = 0;

    const rows = workers.map((w) => {
      let workDaysCount = 0;
      let regHoursSum = 0;
      let otHoursSum = 0;
      let payDaysSum = 0;
      let payVndSum = 0;
      const cells = daysMeta.map((dm, idx) => {
        const dayObj = attMap[dm.iso];
        const rec = dayObj && dayObj.records ? dayObj.records[w.id] : null;
        if (!rec) {
          return { iso: dm.iso, status: "empty", regHours: 0, otHours: 0, payDays: 0, payVnd: 0 };
        }
        if (rec.status === "absent") {
          return { iso: dm.iso, status: "absent", regHours: 0, otHours: 0, payDays: 0, payVnd: 0 };
        }
        const p = calcWorkerDayPay(w, rec);
        if (p.regHours > 0 || p.otHours > 0) {
          workDaysCount++;
          dailyHeadcount[idx]++;
        }
        regHoursSum += p.regHours;
        otHoursSum += p.otHours;
        payDaysSum += p.payDays;
        payVndSum += p.payVnd;
        return { iso: dm.iso, status: "present", regHours: p.regHours, otHours: p.otHours, otMult: p.otMult, payDays: p.payDays, payVnd: p.payVnd };
      });
      const regDaysSum = regHoursSum / 8;
      if (workDaysCount > 0) activeWorkers++;
      grandRegDays += regDaysSum;
      grandOtHours += otHoursSum;
      grandPayDays += payDaysSum;
      grandPayVnd += payVndSum;
      const adj = getMonthlyWorkerAdj(monthKey, w.id);
      const netPayVnd = Math.round(payVndSum + adj.bonusPenalty - adj.advance);
      grandAdvance += adj.advance;
      grandBonusPenalty += adj.bonusPenalty;
      grandNetPay += netPayVnd;
      return { worker: w, cells, workDaysCount, regDaysSum, otHoursSum, payDaysSum, payVndSum, advance: adj.advance, bonusPenalty: adj.bonusPenalty, netPayVnd };
    });

    return {
      monthKey, daysInMonth, daysMeta, rows, dailyHeadcount,
      activeWorkers, totalWorkers: workers.length,
      grandRegDays, grandOtHours, grandPayDays, grandPayVnd, grandAdvance, grandBonusPenalty, grandNetPay
    };
  }

  function renderMonthlyAttendanceMatrix() {
    const kpiBox = $("maKpiStrip");
    const wrap = $("maMatrixWrap");
    if (!wrap) return;
    if (!maSelectedMonth) maSelectedMonth = (laborSelectedDate || todayIsoDate()).slice(0, 7);
    if ($("maMonthInput") && $("maMonthInput").value !== maSelectedMonth) {
      $("maMonthInput").value = maSelectedMonth;
    }

    const teamSel = $("maTeamFilter");
    if (teamSel) {
      const curTeam = teamSel.value || "all";
      const allTeams = Array.from(new Set(
        (state.workerDirectory || []).map((w) => (w.team && w.team.trim()) ? w.team.trim() : "Chưa rõ tổ đội")
      )).sort();
      teamSel.innerHTML = '<option value="all">Tất cả tổ đội</option>' +
        allTeams.map((t) => '<option value="' + escapeHtml(t) + '"' + (curTeam === t ? " selected" : "") + '>' + escapeHtml(t) + '</option>').join("");
    }

    const teamFilter = teamSel ? teamSel.value : "all";
    const cellMode = $("maCellMode") ? $("maCellMode").value : "pay";
    const data = computeMonthlyAttendanceData(maSelectedMonth, teamFilter);

    if (kpiBox) {
      kpiBox.innerHTML =
        '<div class="kpi-card">' +
          '<span class="kpi-label">👷 Nhân sự có chấm công</span>' +
          '<span class="kpi-val kpi-ok">' + data.activeWorkers + ' / ' + data.totalWorkers + ' người</span>' +
          '<span class="kpi-sub">Tháng ' + escapeHtml(data.monthKey) + '</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">📋 Tổng công hành chính</span>' +
          '<span class="kpi-val">' + formatNum(data.grandRegDays, 2) + ' công</span>' +
          '<span class="kpi-sub">Chuẩn 8h = 1 công</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">🌙 Tổng giờ tăng ca (OT)</span>' +
          '<span class="kpi-val kpi-warn">' + formatNum(data.grandOtHours, 1) + ' giờ</span>' +
          '<span class="kpi-sub">Tổng quy lương: ' + formatNum(data.grandPayDays, 2) + ' công</span>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<span class="kpi-label">💰 Thực lĩnh toàn tháng</span>' +
          '<span class="kpi-val kpi-good">' + formatVnd(data.grandNetPay) + '</span>' +
          '<span class="kpi-sub">Tổng công: ' + formatVnd(data.grandPayVnd) + ' · Ứng: ' + formatVnd(data.grandAdvance) + '</span>' +
        '</div>';
    }

    if (!data.rows.length) {
      wrap.innerHTML = '<div style="text-align:center;padding:28px 14px;color:#94a3b8;font-size:12.5px;">Chưa có công nhân nào trong Danh bạ để tổng hợp tháng ' + escapeHtml(data.monthKey) + '. Hãy thêm công nhân trong <b>👥 Danh bạ CN</b> hoặc tách từ <b>📷 Chấm công ảnh</b>.</div>';
      return;
    }

    const headDaysHtml = data.daysMeta.map((dm) =>
      '<th class="ma-day-col' + (dm.isWknd ? " ma-wknd" : "") + '" title="' + dm.iso + ' (' + dm.dowLabel + ')">' +
        dm.dd + '<br><span style="font-size:9.5px;font-weight:400;opacity:0.8;">' + dm.dowLabel + '</span>' +
      '</th>'
    ).join("");

    const bodyRowsHtml = data.rows.map((r, idx) => {
      const w = r.worker;
      const cellsHtml = r.cells.map((c, ci) => {
        const dm = data.daysMeta[ci];
        let cls = "ma-cell-empty";
        let txt = "·";
        let title = w.name + " — " + c.iso + ": Chưa chấm (bấm để chấm công ngày này)";
        if (c.status === "absent") {
          cls = "ma-cell-abs";
          txt = "V";
          title = w.name + " — " + c.iso + ": Vắng (bấm để sửa)";
        } else if (c.status === "present") {
          if (c.otHours > 0) cls = "ma-cell-ot";
          else if (c.payDays >= 0.99) cls = "ma-cell-full";
          else cls = "ma-cell-half";
          if (cellMode === "hours") {
            txt = c.otHours > 0 ? (formatNum(c.regHours, 0) + "+" + formatNum(c.otHours, 1)) : (formatNum(c.regHours, 1) + "h");
          } else {
            txt = formatNum(c.payDays, c.payDays % 1 === 0 ? 0 : 2);
          }
          title = w.name + " — " + c.iso + ": " + formatNum(c.regHours, 1) + "h thường" +
            (c.otHours > 0 ? (" + " + formatNum(c.otHours, 1) + "h OT×" + c.otMult) : "") +
            " = " + formatNum(c.payDays, 2) + " công (" + formatVnd(c.payVnd) + ")";
        }
        return '<td class="' + (dm.isWknd ? "ma-wknd" : "") + '">' +
          '<span class="ma-cell-btn ' + cls + '" data-ma-jump="' + c.iso + '" title="' + escapeHtml(title) + '">' + txt + '</span>' +
        '</td>';
      }).join("");

      return (
        '<tr>' +
          '<td class="ma-col-worker">' +
            '<div style="font-weight:600;color:#f8fafc;overflow:hidden;text-overflow:ellipsis;">' + (idx + 1) + '. ' + escapeHtml(w.name) + '</div>' +
            '<div style="font-size:10.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;">' + escapeHtml([w.team || "Chưa gán tổ", w.trade].filter(Boolean).join(" · ")) + '</div>' +
          '</td>' +
          cellsHtml +
          '<td class="ma-sum-col">' + r.workDaysCount + '</td>' +
          '<td class="ma-sum-col">' + formatNum(r.regDaysSum, 2) + '</td>' +
          '<td class="ma-sum-col" style="color:' + (r.otHoursSum > 0 ? "#7dd3fc" : "#64748b") + ';">' + formatNum(r.otHoursSum, 1) + 'h</td>' +
          '<td class="ma-sum-col" style="color:#4ade80;">' + formatNum(r.payDaysSum, 2) + '</td>' +
          '<td class="ma-sum-col" style="color:#94a3b8;">' + formatVnd(w.wagePerDay || 450000) + '</td>' +
          '<td class="ma-sum-col" style="color:#cbd5e1;">' + formatVnd(r.payVndSum) + '</td>' +
          '<td class="ma-sum-col"><input type="number" step="50000" min="0" class="ma-adj-inp" data-ma-adv="' + escapeHtml(w.id) + '" value="' + r.advance + '" title="Tạm ứng trong tháng (đ)"></td>' +
          '<td class="ma-sum-col"><input type="number" step="50000" class="ma-adj-inp" data-ma-bp="' + escapeHtml(w.id) + '" value="' + r.bonusPenalty + '" title="Thưởng (+) hoặc Phạt (-) trong tháng (đ)"></td>' +
          '<td class="ma-sum-col" style="color:#4ade80;font-weight:700;">' + formatVnd(r.netPayVnd) + '</td>' +
        '</tr>'
      );
    }).join("");

    const footDaysHtml = data.dailyHeadcount.map((cnt, ci) => {
      const dm = data.daysMeta[ci];
      return '<td class="' + (dm.isWknd ? "ma-wknd" : "") + '" style="color:' + (cnt > 0 ? "#38bdf8" : "#475569") + ';">' + (cnt > 0 ? cnt : "·") + '</td>';
    }).join("");

    wrap.innerHTML =
      '<table class="ma-table">' +
        '<thead><tr>' +
          '<th class="ma-col-worker">Công nhân / Tổ đội</th>' +
          headDaysHtml +
          '<th>Ngày làm</th>' +
          '<th>Công chuẩn</th>' +
          '<th>Giờ OT</th>' +
          '<th>Tổng công</th>' +
          '<th>Đơn giá</th>' +
          '<th>Thành tiền</th><th>Tạm ứng</th><th>Thưởng/Phạt</th><th>Thực lĩnh</th>' +
        '</tr></thead>' +
        '<tbody>' + bodyRowsHtml + '</tbody>' +
        '<tfoot><tr>' +
          '<td class="ma-col-worker">TỔNG QUÂN SỐ / THÁNG</td>' +
          footDaysHtml +
          '<td>—</td>' +
          '<td>' + formatNum(data.grandRegDays, 2) + '</td>' +
          '<td style="color:#7dd3fc;">' + formatNum(data.grandOtHours, 1) + 'h</td>' +
          '<td style="color:#4ade80;">' + formatNum(data.grandPayDays, 2) + '</td>' +
          '<td>—</td>' +
          '<td style="color:#cbd5e1;">' + formatVnd(data.grandPayVnd) + '</td>' +
          '<td style="color:#f87171;">' + formatVnd(data.grandAdvance) + '</td>' +
          '<td style="color:#7dd3fc;">' + formatVnd(data.grandBonusPenalty) + '</td>' +
          '<td style="color:#4ade80;">' + formatVnd(data.grandNetPay) + '</td>' +
        '</tr></tfoot>' +
      '</table>';

    wrap.querySelectorAll("[data-ma-adv]").forEach((inp) => {
      if (!hasPerm("edit_payroll")) { inp.disabled = true; inp.classList.add("is-perm-locked"); return; }
      inp.addEventListener("change", () => {
        const adj = getMonthlyWorkerAdj(data.monthKey, inp.dataset.maAdv, true);
        adj.advance = Math.max(0, Number(inp.value) || 0);
        markDirty(); renderMonthlyAttendanceMatrix();
      });
    });
    wrap.querySelectorAll("[data-ma-bp]").forEach((inp) => {
      if (!hasPerm("edit_payroll")) { inp.disabled = true; inp.classList.add("is-perm-locked"); return; }
      inp.addEventListener("change", () => {
        const adj = getMonthlyWorkerAdj(data.monthKey, inp.dataset.maBp, true);
        adj.bonusPenalty = Number(inp.value) || 0;
        markDirty(); renderMonthlyAttendanceMatrix();
      });
    });
    wrap.querySelectorAll("[data-ma-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        const iso = el.dataset.maJump;
        if (!iso) return;
        laborSelectedDate = iso;
        closeModal("modalMonthlyAttendance");
        renderLaborView();
        showToast("Đã chuyển tới bảng chấm công ngày " + iso);
      });
    });
  }

  function openMonthlyAttendanceModal(ym) {
    maSelectedMonth = (ym && /^\d{4}-\d{2}$/.test(ym)) ? ym : (laborSelectedDate || todayIsoDate()).slice(0, 7);
    renderMonthlyAttendanceMatrix();
    openModal("modalMonthlyAttendance");
  }

  function buildMonthlyAttendanceZaloSummary() {
    const teamFilter = $("maTeamFilter") ? $("maTeamFilter").value : "all";
    const data = computeMonthlyAttendanceData(maSelectedMonth, teamFilter);
    const lines = ["📅 TỔNG HỢP CHẤM CÔNG & LƯƠNG THÁNG " + data.monthKey];
    if (state.pdfName) lines.push("📄 Dự án: " + state.pdfName);
    if (teamFilter !== "all") lines.push("👥 Tổ đội: " + teamFilter);
    lines.push("--------------------------------");
    data.rows.forEach((r, idx) => {
      if (r.workDaysCount === 0) return;
      const w = r.worker;
      const otTxt = r.otHoursSum > 0 ? (" + " + formatNum(r.otHoursSum, 1) + "h OT") : "";
      lines.push((idx + 1) + ". " + w.name + (w.team ? (" [" + w.team + "]") : "") + ": " +
        r.workDaysCount + " ngày (" + formatNum(r.regDaysSum, 2) + " công" + otTxt + ") = " +
        formatNum(r.payDaysSum, 2) + " công | " + formatVnd(r.payVndSum));
    });
    lines.push("--------------------------------");
    lines.push("👷 Nhân sự: " + data.activeWorkers + "/" + data.totalWorkers + " | Công chuẩn: " + formatNum(data.grandRegDays, 2) +
      " | OT: " + formatNum(data.grandOtHours, 1) + "h | Quy lương: " + formatNum(data.grandPayDays, 2) + " công");
    lines.push("💰 TỔNG QUỸ LƯƠNG THÁNG: " + formatVnd(data.grandPayVnd));
    return lines.join("\n");
  }

  function exportMonthlyAttendanceCsv() {
    const teamFilter = $("maTeamFilter") ? $("maTeamFilter").value : "all";
    const data = computeMonthlyAttendanceData(maSelectedMonth, teamFilter);
    if (!data.rows.length) { showToast("Chưa có dữ liệu công nhân để xuất CSV"); return; }
    const esc = (v) => '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"';
    const header = [
      "STT", "Họ và tên", "Mã CN", "Tổ đội", "Nghề",
      ...data.daysMeta.map((dm) => "N" + dm.dd + " (" + dm.dowLabel + ")"),
      "Số ngày làm", "Công hành chính", "Tổng giờ OT", "Tổng công quy lương", "Đơn giá/công (đ)", "Thành tiền (đ)", "Tạm ứng (đ)", "Thưởng/Phạt (đ)", "Thực lĩnh (đ)"
    ];
    const rows = [header.map(esc).join(",")];
    data.rows.forEach((r, idx) => {
      const w = r.worker;
      const dayVals = r.cells.map((c) => {
        if (c.status === "absent") return "V";
        if (c.status === "present") return Number(c.payDays.toFixed(2));
        return "";
      });
      rows.push([
        idx + 1, w.name, w.code || "", w.team || "", w.trade || "",
        ...dayVals,
        r.workDaysCount, r.regDaysSum.toFixed(2), r.otHoursSum.toFixed(1),
        r.payDaysSum.toFixed(2), w.wagePerDay || 450000, r.payVndSum, r.advance, r.bonusPenalty, r.netPayVnd
      ].map(esc).join(","));
    });
    rows.push([
      "", "TỔNG CỘNG / QUÂN SỐ NGÀY", "", "", "",
      ...data.dailyHeadcount.map((c) => c || ""),
      "", data.grandRegDays.toFixed(2), data.grandOtHours.toFixed(1),
      data.grandPayDays.toFixed(2), "", data.grandPayVnd, data.grandAdvance, data.grandBonusPenalty, data.grandNetPay
    ].map(esc).join(","));

    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    deliverFileToUser(blob, "Horizon_BangChamCongThang_" + data.monthKey + ".csv", "text/csv");
  }


  // =========================================================================
  // 11D. RBAC DEPARTMENT PERMISSIONS, WATERMARK, PUNCH-LIST PDF & GUIDE (v2.0.20)
  // =========================================================================
  const LS_ROLE_CFG_KEY = "horizon_v2_role_cfg";
  const ROLE_DEFS = [
    {
      id: "admin", icon: "👑", name: "Chỉ huy trưởng / Admin",
      desc: "Toàn quyền: vẽ, tách, tiến độ, chấm công ảnh, lương tháng, chốt khóa công, duyệt QC, Cloud & cấu hình phân quyền.",
      perms: ["draw", "progress", "qc_edit", "qc_approve", "attendance", "lock_attendance", "edit_payroll", "cloud_admin"]
    },
    {
      id: "site_eng", icon: "📐", name: "Kỹ thuật thi công (KTTC)",
      desc: "Vẽ mặt bằng, tách khối lượng, cập nhật tiến độ & ghi nhận lỗi hiện trường; chỉ xem bảng công/lương.",
      perms: ["draw", "progress", "qc_edit"]
    },
    {
      id: "qa_qc", icon: "🔍", name: "QA / QC & Nghiệm thu",
      desc: "Quản lý 7 lớp nghiệm thu, chụp ảnh Trước–Sau, duyệt đạt NT & xuất Biên bản Punch-list PDF; khóa sửa lương/công nhật.",
      perms: ["qc_edit", "qc_approve"]
    },
    {
      id: "hr_time", icon: "👷", name: "Hành chính / Nhân sự",
      desc: "Quản lý Danh bạ CN, chấm công bằng ảnh Vào/Tan ca, chốt khóa công ngày, bảng tháng & tạm ứng; khóa sửa hình học bản vẽ.",
      perms: ["attendance", "lock_attendance", "edit_payroll"]
    },
    {
      id: "qs_cost", icon: "💰", name: "QS / Kế toán công trường",
      desc: "Xem & xuất Tách KL, Tiến độ, Công nhật, sửa đơn giá/tạm ứng/thưởng phạt bảng lương tháng; khóa sửa bản vẽ & duyệt QC.",
      perms: ["progress", "edit_payroll"]
    },
    {
      id: "viewer", icon: "👁️", name: "Ban QLDA / Tổng thầu (Chỉ xem)",
      desc: "Chế độ chỉ xem an toàn: soi bản vẽ, bật/tắt 7 lớp nghiệm thu, xem ảnh Trước–Sau, xuất PDF & Biên bản Punch-list.",
      perms: []
    }
  ];

  const PERM_LABELS = [
    { key: "draw", label: "✏️ Vẽ, Khoanh vùng, Viết tay, Sửa đỉnh" },
    { key: "progress", label: "📊 Cập nhật Tiến độ & Kế hoạch Ncons" },
    { key: "qc_edit", label: "📷 Tạo ghim lỗi & Chụp ảnh Trước–Sau" },
    { key: "qc_approve", label: "✅ Duyệt đạt Nghiệm thu (QC)" },
    { key: "attendance", label: "👷 Danh bạ CN & Chấm công bằng ảnh" },
    { key: "lock_attendance", label: "🔒 Chốt & Khóa bảng chấm công ngày" },
    { key: "edit_payroll", label: "💰 Đơn giá công, Tạm ứng & Thưởng/Phạt" },
    { key: "cloud_admin", label: "☁️ Quản trị Cloud & Đổi mã PIN" }
  ];

  let roleCfg = { role: "admin", operatorName: "", pin: "" };
  try {
    const rawRole = safeLsGet(LS_ROLE_CFG_KEY);
    if (rawRole) {
      const parsed = JSON.parse(rawRole);
      if (parsed && typeof parsed === "object") {
        roleCfg = {
          role: ROLE_DEFS.some((r) => r.id === parsed.role) ? parsed.role : "admin",
          operatorName: String(parsed.operatorName || ""),
          pin: String(parsed.pin || "")
        };
      }
    }
  } catch (_) {}

  function saveRoleCfg() {
    safeLsSet(LS_ROLE_CFG_KEY, JSON.stringify(roleCfg));
  }

  function getRoleMeta(roleId) {
    return ROLE_DEFS.find((r) => r.id === roleId) || ROLE_DEFS[0];
  }

  function hasPerm(permKey) {
    const meta = getRoleMeta(roleCfg.role);
    return meta.perms.includes(permKey);
  }

  function requirePerm(permKey, actionLabel) {
    if (hasPerm(permKey)) return true;
    const meta = getRoleMeta(roleCfg.role);
    showToast("🔐 Vai trò [" + meta.name + "] không có quyền " + (actionLabel || "thực hiện thao tác này") + ". Chuyển vai trò ở góc trên phải!");
    return false;
  }

  function applyRolePermissions() {
    const meta = getRoleMeta(roleCfg.role);
    const btn = $("btnRoleSwitch");
    if (btn) {
      btn.textContent = meta.icon + " " + meta.name.split("/")[0].trim();
      btn.title = "Phòng ban hiện tại: " + meta.name + (roleCfg.operatorName ? (" (" + roleCfg.operatorName + ")") : "") + " — Bấm để đổi vai trò";
    }
    const toggleLock = (el, allowed, msg) => {
      if (!el) return;
      el.classList.toggle("is-perm-locked", !allowed);
      el.disabled = !allowed;
      if (!allowed && msg) el.title = "🔐 Khóa theo phân quyền: " + msg;
    };
    toggleLock($("btnDeleteMenu"), hasPerm("draw"), "Chỉ Admin / KTTC được xóa nét vẽ");
    toggleLock($("btnProgAdd"), hasPerm("progress"), "Chỉ Admin / KTTC / QS được thêm tiến độ");
    toggleLock($("btnProgLoadHorizonPlan"), hasPerm("progress"), "Chỉ Admin / KTTC / QS được nạp KH");
    toggleLock($("btnLaborAdd"), hasPerm("attendance") || hasPerm("edit_payroll"), "Chỉ Admin / Nhân sự / QS được lập phiếu công nhật");
    toggleLock($("btnLaborPhotoCheck"), hasPerm("attendance"), "Chỉ Admin / Nhân sự được chấm công bằng ảnh");
    toggleLock($("btnLaborExtCrew"), hasPerm("attendance"), "Chỉ Admin / Nhân sự được chấm công tổ tuyển ngoài");
    toggleLock($("btnLaborWorkerDir"), hasPerm("attendance") || hasPerm("edit_payroll"), "Chỉ Admin / Nhân sự / QS được quản lý danh bạ CN");
    toggleLock($("btnCloud"), hasPerm("cloud_admin") || hasPerm("draw"), "Chế độ chỉ xem không sửa cấu hình Cloud");

    document.querySelectorAll("#toolRow .tool-btn").forEach((tb) => {
      const t = tb.dataset.tool;
      if (t === "pan" || t === "measure") return;
      const allowed = (t === "text") ? (hasPerm("draw") || hasPerm("qc_edit")) : hasPerm("draw");
      tb.classList.toggle("is-perm-locked", !allowed);
    });
  }

  function renderRoleAccessModal() {
    const meta = getRoleMeta(roleCfg.role);
    if ($("roleCurrentLabel")) $("roleCurrentLabel").textContent = meta.icon + " " + meta.name + (roleCfg.operatorName ? (" — " + roleCfg.operatorName) : "");
    if ($("roleOperatorNameInput")) $("roleOperatorNameInput").value = roleCfg.operatorName || "";
    if ($("rolePinStatus")) $("rolePinStatus").textContent = roleCfg.pin ? "🔒 Đang bật PIN bảo vệ nhóm quyền quản trị" : "Chưa đặt PIN (chuyển vai trò tự do)";

    const grid = $("roleCardsGrid");
    if (grid) {
      grid.innerHTML = ROLE_DEFS.map((r) =>
        '<button type="button" class="role-card' + (r.id === roleCfg.role ? " is-active" : "") + '" data-select-role="' + r.id + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;width:100%;">' +
            '<strong style="font-size:12.5px;color:#f8fafc;">' + r.icon + ' ' + escapeHtml(r.name) + '</strong>' +
            (r.id === roleCfg.role ? '<span style="font-size:10.5px;color:#4ade80;font-weight:700;">ĐANG CHỌN</span>' : '') +
          '</div>' +
          '<small style="font-size:11px;color:#94a3b8;line-height:1.4;">' + escapeHtml(r.desc) + '</small>' +
        '</button>'
      ).join("");
      grid.querySelectorAll("[data-select-role]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetId = btn.dataset.selectRole;
          if (targetId === roleCfg.role) return;
          const protectedRoles = ["admin", "hr_time", "qs_cost"];
          if (roleCfg.pin && protectedRoles.includes(targetId)) {
            const entered = window.prompt("Nhập mã PIN để chuyển sang vai trò " + getRoleMeta(targetId).name + ":");
            if (entered !== roleCfg.pin) {
              showToast("❌ Mã PIN không đúng!");
              return;
            }
          }
          roleCfg.role = targetId;
          saveRoleCfg();
          applyRolePermissions();
          renderRoleAccessModal();
          if (currentTab === "labor") renderLaborView();
          if (currentTab === "progress") renderProgressView();
          showToast("🔐 Đã chuyển sang vai trò: " + getRoleMeta(targetId).name);
        });
      });
    }

    const tbl = $("roleMatrixTable");
    if (tbl) {
      tbl.innerHTML =
        '<thead><tr><th>Chức năng / Quyền hạn</th>' +
          ROLE_DEFS.map((r) => '<th title="' + escapeHtml(r.name) + '">' + r.icon + '<br>' + escapeHtml(r.name.split(" ")[0]) + '</th>').join("") +
        '</tr></thead><tbody>' +
        PERM_LABELS.map((p) =>
          '<tr><td>' + escapeHtml(p.label) + '</td>' +
          ROLE_DEFS.map((r) => '<td>' + (r.perms.includes(p.key) ? '<span style="color:#4ade80;font-weight:700;">✓</span>' : '<span style="color:#475569;">—</span>') + '</td>').join("") +
          '</tr>'
        ).join("") +
        '</tbody>';
    }
  }

  function openRoleAccessModal() {
    renderRoleAccessModal();
    openModal("modalRoleAccess");
  }

  function getMonthlyWorkerAdj(monthKey, workerId, createIfMissing) {
    if (!state.monthlyPayrollAdj || typeof state.monthlyPayrollAdj !== "object") state.monthlyPayrollAdj = {};
    if (!state.monthlyPayrollAdj[monthKey]) {
      if (!createIfMissing) return { advance: 0, bonusPenalty: 0, note: "" };
      state.monthlyPayrollAdj[monthKey] = {};
    }
    if (!state.monthlyPayrollAdj[monthKey][workerId]) {
      if (!createIfMissing) return { advance: 0, bonusPenalty: 0, note: "" };
      state.monthlyPayrollAdj[monthKey][workerId] = { advance: 0, bonusPenalty: 0, note: "" };
    }
    return state.monthlyPayrollAdj[monthKey][workerId];
  }

  function stampWatermarkOnDataUrl(dataUrl, text) {
    return new Promise((resolve) => {
      if (!dataUrl || !text) { resolve(dataUrl); return; }
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        const cv = document.createElement("canvas");
        cv.width = img.naturalWidth || img.width;
        cv.height = img.naturalHeight || img.height;
        const ctx = cv.getContext("2d");
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
        const fs = Math.max(14, Math.round(cv.width / 46));
        ctx.font = "bold " + fs + "px sans-serif";
        const padX = Math.round(fs * 0.7);
        const padY = Math.round(fs * 0.45);
        const tw = ctx.measureText(text).width;
        const bw = Math.min(cv.width - 12, tw + padX * 2);
        const bh = fs + padY * 2;
        const bx = cv.width - bw - 8;
        const by = cv.height - bh - 8;
        ctx.fillStyle = "rgba(2, 6, 23, 0.76)";
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(text, bx + padX, by + fs + Math.round(padY * 0.55), bw - padX * 2);
        resolve(cv.toDataURL("image/jpeg", 0.72));
      };
      img.src = dataUrl;
    });
  }

  function generateNextQcCode(layerId) {
    const prefixMap = {
      qc_rebar: "TC", qc_h1h2: "H12", qc_crack: "MN", qc_tierod: "TY",
      qc_defect: "DF", qc_formwork: "CP", qc_clean: "VS"
    };
    const pref = prefixMap[layerId] || "GC";
    const existingCount = (state.pins || []).filter((p) => p.layerId === layerId).length;
    return pref + "-" + String(existingCount + 1).padStart(2, "0");
  }

  function exportQcPunchListPdf() {
    const layerFilter = ($("qcLayerFilter") && $("qcLayerFilter").value) || "all";
    const statusFilter = ($("qcStatusFilter") && $("qcStatusFilter").value) || "all";
    const pins = (state.pins || []).filter((p) => {
      if (layerFilter !== "all" && p.layerId !== layerFilter) return false;
      if (statusFilter === "photos") return Array.isArray(p.photos) && p.photos.length > 0;
      if (statusFilter !== "all" && (p.status || "info") !== statusFilter) return false;
      return true;
    });
    if (!pins.length) {
      showToast("Không có điểm kiểm tra / lỗi nào phù hợp bộ lọc để xuất biên bản!");
      return;
    }

    // Capture quick snapshot of base canvas with numbered markers
    let mapSnapshot = "";
    try {
      const baseCv = $("pdfBaseCanvas");
      if (baseCv && baseCv.width > 10 && baseCv.height > 10) {
        const snap = document.createElement("canvas");
        const maxW = 1100;
        const sc = Math.min(1, maxW / baseCv.width);
        snap.width = Math.max(1, Math.round(baseCv.width * sc));
        snap.height = Math.max(1, Math.round(baseCv.height * sc));
        const sctx = snap.getContext("2d");
        sctx.fillStyle = "#ffffff";
        sctx.fillRect(0, 0, snap.width, snap.height);
        sctx.drawImage(baseCv, 0, 0, snap.width, snap.height);
        const sx = snap.width / Math.max(1, state.worldW);
        const sy = snap.height / Math.max(1, state.worldH);
        pins.forEach((p, i) => {
          const px = p.x * sx;
          const py = p.y * sy;
          const col = p.status === "done" ? "#16a34a" : (p.status === "fixing" ? "#d97706" : "#dc2626");
          sctx.beginPath();
          sctx.arc(px, py, 10, 0, Math.PI * 2);
          sctx.fillStyle = col;
          sctx.fill();
          sctx.lineWidth = 2;
          sctx.strokeStyle = "#ffffff";
          sctx.stroke();
          sctx.fillStyle = "#ffffff";
          sctx.font = "bold 10px sans-serif";
          sctx.textAlign = "center";
          sctx.textBaseline = "middle";
          sctx.fillText(String(i + 1), px, py);
        });
        mapSnapshot = snap.toDataURL("image/jpeg", 0.85);
      }
    } catch (_) {}

    const stLabels = { open: "Cần xử lý", fixing: "Đang khắc phục", done: "Đã đạt NT", info: "Ghi chú" };
    const rowsHtml = pins.map((p, idx) => {
      const lay = getLayer(p.layerId);
      const code = p.qcCode || generateNextQcCode(p.layerId);
      const photos = Array.isArray(p.photos) ? p.photos : [];
      const beforePh = photos.filter((x) => x.phase !== "after");
      const afterPh = photos.filter((x) => x.phase === "after");
      const renderPh = (arr) => arr.length
        ? arr.map((ph) => '<img src="' + ph.dataUrl + '" style="width:115px;height:86px;object-fit:cover;border:1px solid #cbd5e1;border-radius:4px;margin:2px;">').join("")
        : '<span style="color:#94a3b8;font-size:11px;">Chưa có ảnh</span>';
      return (
        '<tr>' +
          '<td style="text-align:center;font-weight:700;">' + (idx + 1) + '<br><small style="color:#0284c7;">' + escapeHtml(code) + '</small></td>' +
          '<td><strong>' + escapeHtml(lay ? lay.name : "Mặt bằng") + '</strong><br><small>' + escapeHtml(stLabels[p.status || "info"] || "Ghi chú") + '</small></td>' +
          '<td style="white-space:pre-wrap;">' + escapeHtml(p.text || "") + '</td>' +
          '<td style="text-align:center;">' + renderPh(beforePh) + '</td>' +
          '<td style="text-align:center;">' + renderPh(afterPh) + '</td>' +
        '</tr>'
      );
    }).join("");

    const win = window.open("", "_blank");
    if (!win) {
      showToast("Trình duyệt đang chặn cửa sổ mới — hãy cho phép popup để in Biên bản PDF!");
      return;
    }
    const todayStr = todayIsoDate();
    const docHtml = '<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><title>Biên bản Punch-list Nghiệm thu — ' + todayStr + '</title>' +
      '<style>body{font-family:Arial,sans-serif;color:#0f172a;margin:16px;font-size:12px;}h1{font-size:16px;margin:0 0 4px;text-align:center;}' +
      '.meta{text-align:center;color:#475569;margin-bottom:12px;font-size:11.5px;}table{width:100%;border-collapse:collapse;margin-top:10px;}' +
      'th,td{border:1px solid #94a3b8;padding:6px;vertical-align:top;}th{background:#f1f5f9;font-size:11.5px;}' +
      '.map-box{text-align:center;margin:10px 0;}.map-box img{max-width:100%;max-height:360px;border:1px solid #64748b;}' +
      '.signs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:26px;text-align:center;page-break-inside:avoid;}' +
      '@media print{.no-print{display:none;}}</style></head><body>' +
      '<div class="no-print" style="text-align:right;margin-bottom:10px;"><button onclick="window.print()" style="padding:7px 14px;background:#0284c7;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;">🖨️ In / Lưu thành PDF</button></div>' +
      '<h1>BIÊN BẢN KIỂM TRA NGHIỆM THU MẶT BẰNG &amp; DANH MỤC LỖI (PUNCH-LIST)</h1>' +
      '<div class="meta">Dự án: Khối Horizon — Bản vẽ: ' + escapeHtml(state.pdfName || "H-SS4-04-001") + ' · Ngày lập: ' + todayStr + ' · Người lập: ' + escapeHtml(roleCfg.operatorName || getRoleMeta(roleCfg.role).name) + ' · Tổng điểm: ' + pins.length + '</div>' +
      (mapSnapshot ? ('<div class="map-box"><img src="' + mapSnapshot + '" alt="Sơ đồ vị trí lỗi"></div>') : '') +
      '<table><thead><tr><th style="width:58px;">STT / Mã</th><th style="width:140px;">Lớp &amp; Trạng thái</th><th>Nội dung lỗi / Yêu cầu khắc phục</th><th style="width:130px;">Ảnh TRƯỚC xử lý</th><th style="width:130px;">Ảnh SAU xử lý</th></tr></thead><tbody>' +
      rowsHtml + '</tbody></table>' +
      '<div class="signs">' +
        '<div><strong>ĐẠI DIỆN TỔNG THẦU PHÚ XUÂN</strong><br><small>(Ký, ghi rõ họ tên)</small><div style="height:64px;"></div><div>Mai Văn Tài</div></div>' +
        '<div><strong>ĐẠI DIỆN NHÀ THẦU NCONS</strong><br><small>(Ký, ghi rõ họ tên)</small><div style="height:64px;"></div><div>Vũ Thành Trung</div></div>' +
        '<div><strong>BỘ PHẬN QA / QC HIỆN TRƯỜNG</strong><br><small>(Ký, ghi rõ họ tên)</small><div style="height:64px;"></div><div>' + escapeHtml(roleCfg.operatorName || "") + '</div></div>' +
      '</div></body></html>';
    win.document.open();
    win.document.write(docHtml);
    win.document.close();
  }

  const GUIDE_SECTIONS = {
    overview:
      '<h4>1. Giới thiệu Horizon PDF Vector v2.0.36</h4>' +
      '<p>Ứng dụng chạy trực tiếp trên trình duyệt (PC, Galaxy Note/S Pen, iPhone/iPad) — không cần cài đặt, dữ liệu lưu riêng theo từng file PDF và có thể đồng bộ nhiều máy qua Supabase Cloud.</p>' +
      '<h4>2. Phân quyền theo 6 Phòng ban (🔐 góc trên phải)</h4>' +
      '<ul>' +
        '<li><strong>👑 Chỉ huy trưởng / Admin:</strong> Toàn quyền mọi chức năng, đặt mã PIN bảo vệ và chốt khóa công.</li>' +
        '<li><strong>📐 Kỹ thuật thi công (KTTC):</strong> Vẽ phân khu, tách khối lượng, cập nhật tiến độ Ncons, tạo ghim lỗi hiện trường.</li>' +
        '<li><strong>🔍 QA / QC &amp; Nghiệm thu:</strong> Bật/tắt 7 lớp nghiệm thu, chụp ảnh Trước–Sau, duyệt đạt NT &amp; xuất Biên bản Punch-list PDF.</li>' +
        '<li><strong>👷 Hành chính / Nhân sự:</strong> Quản lý Danh bạ CN, chấm công bằng ảnh Vào/Tan ca, chốt khóa công ngày &amp; bảng lương tháng.</li>' +
        '<li><strong>💰 QS / Kế toán:</strong> Theo dõi tiến độ, công nhật, chỉnh đơn giá, Tạm ứng, Thưởng/Phạt và xuất CSV bảng lương.</li>' +
        '<li><strong>👁️ Ban QLDA / Tổng thầu (Chỉ xem):</strong> Chế độ Read-only an toàn để kiểm tra bản vẽ, ảnh lỗi và xuất PDF/Biên bản.</li>' +
      '</ul>',
    draw:
      '<h4>Vẽ đa lớp, Khoanh lai Hybrid Lasso &amp; Bút S Pen</h4>' +
      '<ol>' +
        '<li>Bấm <strong>📄 Nạp PDF</strong> để mở bản vẽ kết cấu móng gốc (giữ nét CAD vector 100%).</li>' +
        '<li>Chọn lớp màu ở tầng 1 thanh công cụ dưới (mỗi màu đại diện cho 1 tổ đội / phân khu).</li>' +
        '<li>Dùng <strong>✏️ Khoanh (Hybrid Lasso)</strong> để vừa vẽ tự do vừa chuyển sang nét thẳng nhiều điểm, có khóa góc 90° và kính lúp 3× trên điện thoại.</li>' +
        '<li>Dùng <strong>✍️ Viết tay</strong> để ghi chú bằng bút S Pen hoặc bật <strong>⌨️ Bàn phím</strong> để gõ ghi chú nhiều dòng trực tiếp lên mặt bằng.</li>' +
        '<li>Chuyển sang tab <strong>📑 Tách</strong> để xem diện tích m² từng tổ/lớp và bấm <strong>🖨️ In / PDF</strong> xuất PDF Vector gốc 100%.</li>' +
      '</ol>',
    qc:
      '<h4>Kiểm tra Nghiệm thu Mặt bằng (7 lớp) &amp; Biên bản Punch-list PDF</h4>' +
      '<ol>' +
        '<li>Bấm <strong>📷 Nghiệm thu</strong> trên thanh trên cùng → bấm <strong>✅ Nạp 7 lớp Nghiệm thu</strong> (Thép chờ, Hố H1/H2, Nứt mạch ngừng, Cắt trám ty, Defect BT, Tháo cốp pha, Dọn vệ sinh).</li>' +
        '<li>Chọn công cụ <strong>📝 Ghim chữ</strong>, chấm đúng vị trí lỗi trên mặt bằng → nhập mô tả và bấm <strong>📷 Chụp/Thêm ảnh</strong> từ điện thoại.</li>' +
        '<li>Bấm trực tiếp vào nhãn <strong>TRƯỚC / SAU</strong> trên ảnh thu nhỏ để phân loại ảnh Trước xử lý và Sau xử lý. Hệ thống tự sinh mã lỗi (VD: <code>TC-01</code>, <code>H12-02</code>).</li>' +
        '<li>Khi đi bàn giao với Tổng thầu Phú Xuân, mở <strong>📷 Nghiệm thu</strong> → bấm <strong>🖨️ Biên bản Punch-list PDF</strong> để in/lưu biên bản có sơ đồ chấm đỏ, ảnh Trước–Sau và khung ký tên.</li>' +
      '</ol>',
    labor:
      '<h4>Chấm công ảnh Vào/Tan ca, Tách người &amp; Bảng lương tháng</h4>' +
      '<ol>' +
        '<li>Mở tab <strong>👷 Công nhật</strong> → bấm <strong>👥 Danh bạ CN</strong> để nhập danh sách công nhân kèm ảnh chân dung (hoặc dùng <em>Nhập nhanh nhiều người</em>).</li>' +
        '<li>Đầu ca &amp; cuối ca, bấm <strong>📷 Chấm công ảnh</strong> → chọn <strong>🌅 Ảnh Vào ca</strong> / <strong>🌇 Ảnh Tan ca</strong> → tải ảnh chụp cả tổ (ảnh tự đóng dấu ngày/giờ/tổ đội).</li>' +
        '<li>Kéo khung quanh từng công nhân trên ảnh (hoặc bấm <strong>✨ Tự tách khuôn mặt</strong>), đối chiếu song song với ảnh danh bạ để ghép tên → bấm <strong>✅ Áp vào bảng chấm công ngày</strong>.</li>' +
        '<li>Cuối ngày bấm <strong>🔒 Chốt khóa ngày</strong> để khóa chỉnh sửa, và bấm <strong>🔄 Đẩy sang phiếu năng suất</strong> để chấm điểm hiệu suất theo định mức TT 38/2026/TT-BXD (phân biệt rõ Công sản lượng chính vs Phát sinh/Sửa lỗi).</li>' +
        '<li>Cuối tháng bấm <strong>📅 Tổng hợp tháng</strong> để xem ma trận 31 ngày, nhập <strong>Tạm ứng / Thưởng–Phạt</strong> ra cột <strong>Thực lĩnh</strong>, Copy Zalo hoặc xuất file <strong>CSV bảng lương Excel</strong>.</li>' +
      '</ol>',
    cloud:
      '<h4>Lưu trữ 3 tầng, Đồng bộ Supabase Cloud &amp; Lưu file trên iPhone</h4>' +
      '<ul>' +
        '<li><strong>Tự động lưu theo từng PDF:</strong> Mỗi bản PDF có kho lớp vẽ, ghim lỗi, tiến độ và chấm công riêng trong máy. Chuyển qua lại trong hộp thoại <strong>💾 Lưu</strong>.</li>' +
        '<li><strong>Đồng bộ nhiều máy (☁️ Cloud):</strong> Chạy file <code>SUPABASE_SETUP.sql</code> trên Supabase, nhập URL + Anon Key + Mã phòng bí mật, sau đó gửi mã nối nhanh <code>HZC1:...</code> cho các máy khác trong công trường.</li>' +
        '<li><strong>iPhone / iPad (iOS):</strong> Khi xuất PDF hoặc CSV, dùng nút <em>Chia sẻ / Lưu vào Tệp (Zalo)</em> trong hộp thoại Tệp sẵn sàng.</li>' +
      '</ul>'
  };

  function openUserGuideModal(tabKey) {
    const key = GUIDE_SECTIONS[tabKey] ? tabKey : "overview";
    if ($("guideContentBody")) $("guideContentBody").innerHTML = GUIDE_SECTIONS[key];
    document.querySelectorAll("#guideTabsRow [data-guide-tab]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.guideTab === key);
    });
    openModal("modalUserGuide");
  }


  // =========================================================================
  // 11E. EXTERNAL DAY-LABOR CREW PHOTO HEADCOUNT & SHIFT HOURS (v2.0.22)
  // =========================================================================
  let ecDraft = null; // working copy inside #modalExternalCrew
  let ecShift = "in"; // 'in' | 'out'
  let ecDotType = "skilled"; // 'skilled' | 'helper'
  let ecLoadedImg = null;

  let ecBatchPhotoTargetIdx = -1;

  function calcExternalCrewMetrics(item) {
    const skilled = Math.max(0, Number(item.skilledCount) || 0);
    const helper = Math.max(0, Number(item.helperCount) || 0);
    const totalPeople = skilled + helper;
    const skilledWage = Math.max(0, Number(item.skilledWage) || 0);
    const helperWage = Math.max(0, Number(item.helperWage) || 0);
    const batches = Array.isArray(item.outBatches) ? item.outBatches.filter((b) => b && (Number(b.skilled) > 0 || Number(b.helper) > 0)) : [];

    if (batches.length > 0) {
      let bSkilled = 0, bHelper = 0, regPersonHours = 0, otPersonHours = 0;
      let skilledRegDays = 0, helperRegDays = 0, skilledOtPayDays = 0, helperOtPayDays = 0;
      let maxMult = 1.5;
      batches.forEach((b) => {
        const bs = Math.max(0, Number(b.skilled) || 0);
        const bh = Math.max(0, Number(b.helper) || 0);
        const br = Math.max(0, Number(b.regHours) || 0);
        const bo = Math.max(0, Number(b.otHours) || 0);
        const bm = Math.max(0, (b.otMult !== undefined && b.otMult !== "" && isFinite(Number(b.otMult))) ? Number(b.otMult) : 1.5);
        if (bm > maxMult) maxMult = bm;
        bSkilled += bs;
        bHelper += bh;
        regPersonHours += (bs + bh) * br;
        otPersonHours += (bs + bh) * bo;
        skilledRegDays += (bs * br) / 8;
        helperRegDays += (bh * br) / 8;
        skilledOtPayDays += (bs * bo * bm) / 8;
        helperOtPayDays += (bh * bo * bm) / 8;
      });
      const bTotal = bSkilled + bHelper;
      const effPeople = Math.max(1, bTotal);
      const totalPersonHours = regPersonHours + otPersonHours;
      const totalActualDays = totalPersonHours / 8;
      const totalPayDays = skilledRegDays + helperRegDays + skilledOtPayDays + helperOtPayDays;
      const skilledCost = Math.round((skilledRegDays + skilledOtPayDays) * skilledWage);
      const helperCost = Math.round((helperRegDays + helperOtPayDays) * helperWage);
      const otCost = Math.round(skilledOtPayDays * skilledWage + helperOtPayDays * helperWage);
      const totalCost = skilledCost + helperCost;
      const avgRegH = regPersonHours / effPeople;
      const avgOtH = otPersonHours / effPeople;
      return {
        skilled, helper, totalPeople,
        hasBatches: true, batches,
        batchSkilled: bSkilled, batchHelper: bHelper, batchTotal: bTotal,
        regH: avgRegH, otH: avgOtH, otMult: maxMult,
        otSkilled: bSkilled, otHelper: bHelper, otPeople: bTotal,
        totalHoursPerPerson: avgRegH + avgOtH,
        regPersonHours, otPersonHours, totalPersonHours,
        totalActualDays, totalPayDays, skilledCost, helperCost, otCost, totalCost
      };
    }

    const regH = Math.max(0, Number(item.regHours) || 0);
    const otH = Math.max(0, Number(item.otHours) || 0);
    const otMult = Math.max(0, (item.otMult !== undefined && item.otMult !== "" && isFinite(Number(item.otMult))) ? Number(item.otMult) : 1.5);
    const otSkilled = (item.otSkilled !== null && item.otSkilled !== undefined && item.otSkilled !== "") ? Math.max(0, Number(item.otSkilled)) : skilled;
    const otHelper = (item.otHelper !== null && item.otHelper !== undefined && item.otHelper !== "") ? Math.max(0, Number(item.otHelper)) : helper;
    const otPeople = otSkilled + otHelper;

    const totalHoursPerPerson = regH + otH;
    const regPersonHours = totalPeople * regH;
    const otPersonHours = otPeople * otH;
    const totalPersonHours = regPersonHours + otPersonHours;

    const skilledRegDays = (skilled * regH) / 8;
    const helperRegDays = (helper * regH) / 8;
    const skilledOtPayDays = (otSkilled * otH * otMult) / 8;
    const helperOtPayDays = (otHelper * otH * otMult) / 8;

    const totalActualDays = totalPersonHours / 8;
    const totalPayDays = skilledRegDays + helperRegDays + skilledOtPayDays + helperOtPayDays;

    const skilledCost = Math.round((skilledRegDays + skilledOtPayDays) * skilledWage);
    const helperCost = Math.round((helperRegDays + helperOtPayDays) * helperWage);
    const otCost = Math.round(skilledOtPayDays * skilledWage + helperOtPayDays * helperWage);
    const totalCost = skilledCost + helperCost;

    return {
      skilled, helper, totalPeople,
      hasBatches: false, batches: [],
      batchSkilled: skilled, batchHelper: helper, batchTotal: totalPeople,
      regH, otH, otMult, otSkilled, otHelper, otPeople,
      totalHoursPerPerson, regPersonHours, otPersonHours, totalPersonHours,
      totalActualDays, totalPayDays, skilledCost, helperCost, otCost, totalCost
    };
  }

  function calcEcHoursFromTimes(inTime, outTime, breakH) {
    const mIn = parseTimeToMinutes(inTime);
    const mOut = parseTimeToMinutes(outTime);
    if (mIn === null || mOut === null) return null;
    let diff = mOut - mIn;
    if (diff <= 0) diff += 24 * 60;
    const br = Math.max(0, Number(breakH) || 0);
    const rawH = Math.max(0.5, Math.round(((diff / 60) - br) * 2) / 2);
    const regHours = Math.min(8, rawH);
    const otHours = Math.max(0, Math.round((rawH - 8) * 2) / 2);
    return { totalHours: rawH, regHours, otHours };
  }

  function loadEcPhotoToCanvas() {
    const cv = $("ecCountCanvas");
    const hint = $("ecEmptyHint");
    ecLoadedImg = null;
    if (!cv || !ecDraft) return;
    const dataUrl = ecShift === "out" ? ecDraft.outPhoto : ecDraft.inPhoto;
    if (!dataUrl) {
      cv.width = 1; cv.height = 1; cv.style.display = "none";
      if (hint) hint.style.display = "flex";
      return;
    }
    const img = new Image();
    img.onload = () => {
      ecLoadedImg = img;
      cv.width = img.naturalWidth || img.width || 800;
      cv.height = img.naturalHeight || img.height || 600;
      cv.style.display = "block";
      if (hint) hint.style.display = "none";
      drawEcCanvas();
    };
    img.src = dataUrl;
  }

  function drawEcCanvas() {
    const cv = $("ecCountCanvas");
    if (!cv || !ecLoadedImg || !ecDraft) return;
    const ctx = cv.getContext("2d");
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(ecLoadedImg, 0, 0, W, H);

    const dots = ecShift === "out" ? (ecDraft.outDots || []) : (ecDraft.inDots || []);
    const rad = Math.max(12, Math.round(W / 54));
    const fs = Math.max(11, Math.round(rad * 0.95));
    let skIdx = 0, hpIdx = 0;

    dots.forEach((d) => {
      const px = d.x * W;
      const py = d.y * H;
      const isHelper = d.type === "helper";
      const label = isHelper ? ("P" + (++hpIdx)) : ("T" + (++skIdx));
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fillStyle = isHelper ? "#f59e0b" : "#0284c7";
      ctx.fill();
      ctx.lineWidth = Math.max(2, Math.round(rad / 5));
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold " + fs + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, px, py);
      ctx.restore();
    });

    if ($("ecInCntBadge")) $("ecInCntBadge").textContent = String((ecDraft.inDots || []).length);
    if ($("ecOutCntBadge")) $("ecOutCntBadge").textContent = String((ecDraft.outDots || []).length);
  }

  function syncCountsFromEcDots() {
    if (!ecDraft) return;
    const inDots = ecDraft.inDots || [];
    const outDots = ecDraft.outDots || [];
    if (ecShift === "in" && inDots.length > 0) {
      const sk = inDots.filter((d) => d.type !== "helper").length;
      const hp = inDots.filter((d) => d.type === "helper").length;
      if ($("ecSkilledInput")) $("ecSkilledInput").value = String(sk);
      if ($("ecHelperInput")) $("ecHelperInput").value = String(hp);
    }
    if (ecShift === "out" && outDots.length > 0) {
      if ($("ecOutCountInput")) $("ecOutCountInput").value = String(outDots.length);
      // If no In photo dots yet, populate skilled/helper from Out dots
      if (inDots.length === 0) {
        const sk = outDots.filter((d) => d.type !== "helper").length;
        const hp = outDots.filter((d) => d.type === "helper").length;
        if ($("ecSkilledInput")) $("ecSkilledInput").value = String(sk);
        if ($("ecHelperInput")) $("ecHelperInput").value = String(hp);
      }
    }
    updateEcLivePreview();
  }

  function readEcFormValues() {
    const sk = Math.max(0, Number($("ecSkilledInput") ? $("ecSkilledInput").value : 0) || 0);
    const hp = Math.max(0, Number($("ecHelperInput") ? $("ecHelperInput").value : 0) || 0);
    const rawOut = $("ecOutCountInput") ? $("ecOutCountInput").value.trim() : "";
    const rawOtSk = $("ecOtSkilledInput") ? $("ecOtSkilledInput").value.trim() : "";
    const rawOtHp = $("ecOtHelperInput") ? $("ecOtHelperInput").value.trim() : "";
    return {
      date: ($("ecDateInput") && $("ecDateInput").value) || laborSelectedDate || todayIsoDate(),
      teamName: ($("ecTeamNameInput") ? $("ecTeamNameInput").value : "").trim(),
      workDesc: ($("ecWorkDescInput") ? $("ecWorkDescInput").value : "").trim(),
      skilledCount: sk,
      helperCount: hp,
      outCount: rawOut === "" ? null : Math.max(0, Number(rawOut) || 0),
      inTime: ($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00",
      outTime: ($("ecOutTimeInput") && $("ecOutTimeInput").value) || "17:00",
      breakHours: Math.max(0, Number($("ecBreakHoursInput") ? $("ecBreakHoursInput").value : 1) || 0),
      regHours: Math.max(0, Number($("ecRegHoursInput") ? $("ecRegHoursInput").value : 8) || 0),
      otHours: Math.max(0, Number($("ecOtHoursInput") ? $("ecOtHoursInput").value : 0) || 0),
      otMult: Math.max(0, Number($("ecOtMultInput") ? $("ecOtMultInput").value : 1.5) || 1.5),
      otSkilled: rawOtSk === "" ? null : Math.max(0, Number(rawOtSk) || 0),
      otHelper: rawOtHp === "" ? null : Math.max(0, Number(rawOtHp) || 0),
      skilledWage: Math.max(0, Number($("ecSkilledWageInput") ? $("ecSkilledWageInput").value : 550000) || 0),
      helperWage: Math.max(0, Number($("ecHelperWageInput") ? $("ecHelperWageInput").value : 380000) || 0),
      outBatches: (ecDraft && Array.isArray(ecDraft.outBatches)) ? ecDraft.outBatches : [],
      note: ($("ecNoteInput") ? $("ecNoteInput").value : "").trim()
    };
  }

  function updateEcBatchRecon() {
    const bar = $("ecBatchReconBar");
    if (!bar || !ecDraft) return;
    const skIn = Math.max(0, Number($("ecSkilledInput") ? $("ecSkilledInput").value : 0) || 0);
    const hpIn = Math.max(0, Number($("ecHelperInput") ? $("ecHelperInput").value : 0) || 0);
    const totIn = skIn + hpIn;
    const batches = Array.isArray(ecDraft.outBatches) ? ecDraft.outBatches : [];
    bar.classList.remove("is-ok", "is-warn", "is-err");
    if (!batches.length) {
      bar.innerHTML = 'Mặc định cả tổ tan ca cùng 1 giờ ở trên. Nếu có nhóm về sớm hoặc ở lại tăng ca muộn, bấm <b>➕ Thêm đợt</b> để tách riêng từng giờ ra.';
      return;
    }
    const skOut = batches.reduce((s, b) => s + Math.max(0, Number(b.skilled) || 0), 0);
    const hpOut = batches.reduce((s, b) => s + Math.max(0, Number(b.helper) || 0), 0);
    const totOut = skOut + hpOut;
    const remSk = skIn - skOut;
    const remHp = hpIn - hpOut;
    if ($("ecOutCountInput")) $("ecOutCountInput").value = String(totOut);
    if (totIn > 0 && remSk === 0 && remHp === 0) {
      bar.classList.add("is-ok");
      bar.innerHTML = '✅ <strong>Khớp đủ quân số vào – ra:</strong> ' + totOut + '/' + totIn + ' người (' + skOut + ' Thợ, ' + hpOut + ' Phụ · ' + batches.length + ' đợt tan ca)';
    } else if (remSk < 0 || remHp < 0 || totOut > totIn) {
      bar.classList.add("is-err");
      bar.innerHTML = '🔴 <strong>Vượt quân số vào ca!</strong> Đã chấm ra ' + totOut + ' người (' + skOut + ' Thợ, ' + hpOut + ' Phụ) so với đầu ca ' + totIn + ' người (' + skIn + ' Thợ, ' + hpIn + ' Phụ).';
    } else {
      bar.classList.add("is-warn");
      bar.innerHTML = '⚠️ <strong>Còn ' + (totIn - totOut) + ' người chưa chấm tan ca</strong> (còn ' + Math.max(0, remSk) + ' Thợ, ' + Math.max(0, remHp) + ' Phụ) — bấm <b>➕ Đợt cho người còn lại</b> để chốt đủ.';
    }
  }

  function renderEcOutBatches() {
    const list = $("ecOutBatchesList");
    if (!list || !ecDraft) return;
    if (!Array.isArray(ecDraft.outBatches)) ecDraft.outBatches = [];
    if (!ecDraft.outBatches.length) {
      list.innerHTML = "";
      updateEcBatchRecon();
      updateEcLivePreview();
      return;
    }
    list.innerHTML = ecDraft.outBatches.map((b, idx) => {
      const photoHtml = b.photo
        ? '<img src="' + b.photo + '" data-ecb-zoom="' + idx + '" style="width:36px;height:26px;object-fit:cover;border-radius:4px;border:1px solid #64748b;cursor:pointer;" title="Xem ảnh đợt tan ca">'
        : '';
      return (
        '<div class="ec-batch-row" data-ecb-idx="' + idx + '">' +
          '<div class="ec-batch-row-top">' +
            '<strong style="font-size:11.5px;color:#38bdf8;">⏱️ Nhóm / Đợt #' + (idx + 1) + ' (' + escapeHtml(b.inTime || (($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00")) + '–' + escapeHtml(b.outTime || "17:00") + ')</strong>' +
            '<div style="display:flex;align-items:center;gap:5px;">' +
              photoHtml +
              '<button type="button" data-ecb-photo="' + idx + '" style="padding:2px 6px;font-size:10.5px;">📸 Ảnh nhóm</button>' +
              '<button type="button" class="btn-danger" data-ecb-del="' + idx + '" style="padding:2px 6px;font-size:10.5px;">✕</button>' +
            '</div>' +
          '</div>' +
          '<div class="ec-batch-grid">' +
            '<div><label>🌅 Giờ vào ca</label><input type="time" data-ecb-f="inTime" value="' + escapeHtml(b.inTime || (($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00")) + '"></div>' +
            '<div><label>🌇 Giờ tan ca</label><input type="time" data-ecb-f="outTime" value="' + escapeHtml(b.outTime || "17:00") + '"></div>' +
            '<div><label>Nghỉ trưa (h)</label><input type="number" min="0" max="4" step="0.5" data-ecb-f="breakHours" value="' + (b.breakHours !== undefined ? b.breakHours : 1) + '"></div>' +
            '<div><label>🔵 Số Thợ</label><input type="number" min="0" step="1" data-ecb-f="skilled" value="' + (Number(b.skilled) || 0) + '"></div>' +
            '<div><label>🟠 Số Phụ</label><input type="number" min="0" step="1" data-ecb-f="helper" value="' + (Number(b.helper) || 0) + '"></div>' +
            '<div><label>Giờ thường / OT</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;"><input type="number" min="0" max="12" step="0.5" data-ecb-f="regHours" value="' + (b.regHours !== undefined ? b.regHours : 8) + '" title="Giờ thường"><input type="number" min="0" max="16" step="0.5" data-ecb-f="otHours" value="' + (Number(b.otHours) || 0) + '" title="Giờ tăng ca (OT)"></div></div>' +
          '</div>' +
          '<div style="display:grid;grid-template-columns:80px 1fr;gap:6px;">' +
            '<div><label style="display:block;font-size:10.5px;color:#94a3b8;margin-bottom:2px;">Hệ số OT</label><input type="number" min="0" max="5" step="0.1" data-ecb-f="otMult" value="' + (b.otMult !== undefined ? b.otMult : 1.5) + '" style="width:100%;padding:4px 6px;font-size:12px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#f8fafc;"></div>' +
            '<div><label style="display:block;font-size:10.5px;color:#94a3b8;margin-bottom:2px;">Ghi chú đợt (về sớm / tăng ca...)</label><input type="text" data-ecb-f="note" value="' + escapeHtml(b.note || "") + '" placeholder="VD: Về sớm 16h / Ở lại đổ bê tông" style="width:100%;padding:4px 6px;font-size:12px;border-radius:6px;border:1px solid #475569;background:#0f172a;color:#f8fafc;"></div>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    list.querySelectorAll(".ec-batch-row").forEach((row) => {
      const idx = parseInt(row.dataset.ecbIdx, 10);
      const b = ecDraft.outBatches[idx];
      if (!b) return;
      row.querySelectorAll("[data-ecb-f]").forEach((inp) => {
        const field = inp.dataset.ecbF;
        inp.addEventListener("input", () => {
          if (field === "inTime" || field === "outTime" || field === "note") {
            b[field] = inp.value;
          } else {
            b[field] = Math.max(0, Number(inp.value) || 0);
          }
          if (field === "inTime" || field === "outTime" || field === "breakHours") {
            const inT = b.inTime || (($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00");
            const calc = calcEcHoursFromTimes(inT, b.outTime, b.breakHours);
            const hdr = row.querySelector(".ec-batch-row-top strong");
            if (hdr) hdr.textContent = "⏱️ Nhóm / Đợt #" + (idx + 1) + " (" + inT + "–" + (b.outTime || "17:00") + ")";
            if (calc) {
              b.regHours = calc.regHours;
              b.otHours = calc.otHours;
              const regEl = row.querySelector('[data-ecb-f="regHours"]');
              const otEl = row.querySelector('[data-ecb-f="otHours"]');
              if (regEl) regEl.value = String(calc.regHours);
              if (otEl) otEl.value = String(calc.otHours);
            }
          }
          updateEcBatchRecon();
          updateEcLivePreview();
        });
      });
      const delBtn = row.querySelector("[data-ecb-del]");
      if (delBtn) delBtn.addEventListener("click", () => {
        ecDraft.outBatches.splice(idx, 1);
        renderEcOutBatches();
      });
      const phBtn = row.querySelector("[data-ecb-photo]");
      if (phBtn) phBtn.addEventListener("click", () => {
        ecBatchPhotoTargetIdx = idx;
        if ($("ecBatchPhotoInput")) $("ecBatchPhotoInput").click();
      });
      const zmImg = row.querySelector("[data-ecb-zoom]");
      if (zmImg) zmImg.addEventListener("click", () => {
        openPhotoViewer(b.photo, "🌇 Ảnh Đợt tan ca #" + (idx + 1) + " (" + b.outTime + ")", b.skilled + " Thợ · " + b.helper + " Phụ");
      });
    });

    updateEcBatchRecon();
    updateEcLivePreview();
  }

  function addEcOutBatch(useRemaining) {
    if (!ecDraft) return;
    if (!Array.isArray(ecDraft.outBatches)) ecDraft.outBatches = [];
    const skIn = Math.max(0, Number($("ecSkilledInput") ? $("ecSkilledInput").value : 0) || 0);
    const hpIn = Math.max(0, Number($("ecHelperInput") ? $("ecHelperInput").value : 0) || 0);
    const skUsed = ecDraft.outBatches.reduce((s, b) => s + Math.max(0, Number(b.skilled) || 0), 0);
    const hpUsed = ecDraft.outBatches.reduce((s, b) => s + Math.max(0, Number(b.helper) || 0), 0);
    const remSk = Math.max(0, skIn - skUsed);
    const remHp = Math.max(0, hpIn - hpUsed);
    if (useRemaining && remSk === 0 && remHp === 0) {
      showToast("Đã phân bổ đủ toàn bộ quân số vào ca rồi!");
      return;
    }
    const inT = ($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00";
    const brH = Math.max(0, Number($("ecBreakHoursInput") ? $("ecBreakHoursInput").value : 1) || 0);
    const defOut = ecDraft.outBatches.length === 0 ? (($("ecOutTimeInput") && $("ecOutTimeInput").value) || "17:00") : "19:00";
    const calc = calcEcHoursFromTimes(inT, defOut, brH) || { regHours: 8, otHours: 0 };
    const mult = Math.max(0, Number($("ecOtMultInput") ? $("ecOtMultInput").value : 1.5) || 1.5);
    ecDraft.outBatches.push({
      id: "ob_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      inTime: inT,
      outTime: defOut,
      skilled: useRemaining ? remSk : (ecDraft.outBatches.length === 0 ? Math.min(skIn, remSk) : 0),
      helper: useRemaining ? remHp : (ecDraft.outBatches.length === 0 ? Math.min(hpIn, remHp) : 0),
      breakHours: brH,
      regHours: calc.regHours,
      otHours: calc.otHours,
      otMult: mult,
      photo: "",
      note: ""
    });
    renderEcOutBatches();
  }

  function updateEcLivePreview() {
    const box = $("ecLivePreview");
    if (!box) return;
    const v = readEcFormValues();
    const m = calcExternalCrewMetrics(v);
    box.innerHTML =
      '<div>Quân số: <strong>' + m.totalPeople + ' người</strong> (' + m.skilled + ' Thợ · ' + m.helper + ' Phụ)</div>' +
      '<div>Thời lượng/người: <strong>' + formatNum(m.totalHoursPerPerson, 1) + ' tiếng</strong> (' + formatNum(m.regH, 1) + 'h thường + <strong style="color:#fbbf24;">' + formatNum(m.otH, 1) + 'h OT</strong>)</div>' +
      '<div>Tổng giờ công tổ: <strong>' + formatNum(m.totalPersonHours, 1) + ' giờ</strong> (OT: ' + formatNum(m.otPersonHours, 1) + 'h)</div>' +
      '<div>Quy đổi công: <strong style="color:#38bdf8;">' + formatNum(m.totalPayDays, 2) + ' công lương</strong> (' + formatNum(m.totalActualDays, 2) + ' thực)</div>' +
      '<div style="grid-column:1/-1;">Tổng tiền công nhật: <strong style="color:#4ade80;">' + formatVnd(m.totalCost) + '</strong> (Thợ: ' + formatVnd(m.skilledCost) + ' · Phụ: ' + formatVnd(m.helperCost) + (m.otCost > 0 ? (' · gồm OT: ' + formatVnd(m.otCost)) : '') + ')</div>';
  }

  function setEcShift(sh) {
    ecShift = sh === "out" ? "out" : "in";
    if ($("btnEcShiftIn")) $("btnEcShiftIn").classList.toggle("is-active", ecShift === "in");
    if ($("btnEcShiftOut")) $("btnEcShiftOut").classList.toggle("is-active", ecShift === "out");
    loadEcPhotoToCanvas();
  }

  function setEcDotType(tp) {
    ecDotType = tp === "helper" ? "helper" : "skilled";
    if ($("btnEcMarkSkilled")) $("btnEcMarkSkilled").classList.toggle("is-active", ecDotType === "skilled");
    if ($("btnEcMarkHelper")) $("btnEcMarkHelper").classList.toggle("is-active", ecDotType === "helper");
  }

  function openExternalCrewModal(editId) {
    if (!requirePerm("attendance", "chấm công tổ công nhật tuyển ngoài")) return;
    if (!Array.isArray(state.externalCrewLogs)) state.externalCrewLogs = [];
    const existing = editId ? state.externalCrewLogs.find((x) => x.id === editId) : null;
    ecDraft = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: "",
      date: laborSelectedDate || todayIsoDate(),
      teamName: "", workDesc: "",
      skilledCount: 0, helperCount: 0, outCount: null,
      inTime: "07:00", outTime: "17:00", breakHours: 1,
      regHours: 8, otHours: 1, otMult: 1.5, otSkilled: null, otHelper: null,
      skilledWage: 550000, helperWage: 380000,
      inPhoto: "", outPhoto: "", inDots: [], outDots: [], outBatches: [], note: ""
    };
    if (!Array.isArray(ecDraft.outBatches)) ecDraft.outBatches = [];
    if ($("ecEditId")) $("ecEditId").value = ecDraft.id || "";
    if ($("ecDateInput")) $("ecDateInput").value = ecDraft.date;
    if ($("ecTeamNameInput")) $("ecTeamNameInput").value = ecDraft.teamName || "";
    if ($("ecWorkDescInput")) $("ecWorkDescInput").value = ecDraft.workDesc || "";
    if ($("ecSkilledInput")) $("ecSkilledInput").value = String(ecDraft.skilledCount || 0);
    if ($("ecHelperInput")) $("ecHelperInput").value = String(ecDraft.helperCount || 0);
    if ($("ecOutCountInput")) $("ecOutCountInput").value = ecDraft.outCount !== null && ecDraft.outCount !== undefined ? String(ecDraft.outCount) : "";
    if ($("ecInTimeInput")) $("ecInTimeInput").value = ecDraft.inTime || "07:00";
    if ($("ecOutTimeInput")) $("ecOutTimeInput").value = ecDraft.outTime || "17:00";
    if ($("ecBreakHoursInput")) $("ecBreakHoursInput").value = String(ecDraft.breakHours !== undefined ? ecDraft.breakHours : 1);
    if ($("ecRegHoursInput")) $("ecRegHoursInput").value = String(ecDraft.regHours !== undefined ? ecDraft.regHours : 8);
    if ($("ecOtHoursInput")) $("ecOtHoursInput").value = String(ecDraft.otHours || 0);
    if ($("ecOtMultInput")) $("ecOtMultInput").value = String(ecDraft.otMult !== undefined ? ecDraft.otMult : 1.5);
    if ($("ecOtSkilledInput")) $("ecOtSkilledInput").value = ecDraft.otSkilled !== null && ecDraft.otSkilled !== undefined ? String(ecDraft.otSkilled) : "";
    if ($("ecOtHelperInput")) $("ecOtHelperInput").value = ecDraft.otHelper !== null && ecDraft.otHelper !== undefined ? String(ecDraft.otHelper) : "";
    if ($("ecSkilledWageInput")) $("ecSkilledWageInput").value = String(ecDraft.skilledWage !== undefined ? ecDraft.skilledWage : 550000);
    if ($("ecHelperWageInput")) $("ecHelperWageInput").value = String(ecDraft.helperWage !== undefined ? ecDraft.helperWage : 380000);
    if ($("ecNoteInput")) $("ecNoteInput").value = ecDraft.note || "";
    if ($("ecInCntBadge")) $("ecInCntBadge").textContent = String((ecDraft.inDots || []).length);
    if ($("ecOutCntBadge")) $("ecOutCntBadge").textContent = String((ecDraft.outDots || []).length);

    setEcDotType("skilled");
    setEcShift("in");
    renderEcOutBatches();
    updateEcLivePreview();
    openModal("modalExternalCrew");
  }

  async function handleEcPhotoUpload(file) {
    if (!file || !ecDraft) return;
    try {
      let dataUrl = await compressImageFileToDataUrl(file, 1024, 0.72);
      const dt = ($("ecDateInput") && $("ecDateInput").value) || todayIsoDate();
      const tm = ecShift === "out" ? (($("ecOutTimeInput") && $("ecOutTimeInput").value) || "17:00") : (($("ecInTimeInput") && $("ecInTimeInput").value) || "07:00");
      const tn = ($("ecTeamNameInput") && $("ecTeamNameInput").value.trim()) || "Tổ tuyển ngoài";
      dataUrl = await stampWatermarkOnDataUrl(dataUrl, "HORIZON · " + dt + " " + tm + " · " + (ecShift === "out" ? "TAN CA" : "VÀO CA") + " · " + tn);
      if (ecShift === "out") ecDraft.outPhoto = dataUrl;
      else ecDraft.inPhoto = dataUrl;
      loadEcPhotoToCanvas();
      showToast("Đã tải ảnh " + (ecShift === "out" ? "Tan ca" : "Vào ca") + " — chạm lên từng người để đếm Thợ / Phụ!");
    } catch (_) {
      showToast("Không đọc được file ảnh");
    }
  }

  async function autoCountFacesInEcPhoto() {
    if (!ecLoadedImg || !ecDraft) { showToast("Hãy chụp hoặc tải ảnh cả tổ trước"); return; }
    if (typeof window.FaceDetector !== "function") {
      showToast("Trình duyệt chưa hỗ trợ FaceDetector — hãy chạm trực tiếp lên từng người trên ảnh để đếm nhanh!");
      return;
    }
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 50 });
      const faces = await detector.detect(ecLoadedImg);
      if (!faces || !faces.length) {
        showToast("Không tự nhận diện được khuôn mặt — hãy chạm trực tiếp lên từng người!");
        return;
      }
      const W = ecLoadedImg.naturalWidth || ecLoadedImg.width;
      const H = ecLoadedImg.naturalHeight || ecLoadedImg.height;
      const arr = ecShift === "out" ? ecDraft.outDots : ecDraft.inDots;
      faces.forEach((fc) => {
        if (!fc.boundingBox) return;
        const cx = Math.max(0.02, Math.min(0.98, (fc.boundingBox.x + fc.boundingBox.width / 2) / W));
        const cy = Math.max(0.02, Math.min(0.98, (fc.boundingBox.y + fc.boundingBox.height / 2) / H));
        arr.push({ x: cx, y: cy, type: ecDotType });
      });
      drawEcCanvas();
      syncCountsFromEcDots();
      showToast("Đã tự đếm " + faces.length + " người trên ảnh!");
    } catch (_) {
      showToast("Tự đếm không khả dụng trên thiết bị này — hãy chạm trực tiếp lên từng người trên ảnh!");
    }
  }

  function saveExternalCrewModal() {
    if (!ecDraft) return;
    const v = readEcFormValues();
    if (!v.teamName) { showToast("Vui lòng nhập Tên tổ / Cai thầu tuyển ngoài"); if ($("ecTeamNameInput")) $("ecTeamNameInput").focus(); return; }
    if (v.skilledCount + v.helperCount <= 0) { showToast("Số lượng Thợ + Phụ phải lớn hơn 0"); return; }
    if (!Array.isArray(state.externalCrewLogs)) state.externalCrewLogs = [];

    const editId = ($("ecEditId") && $("ecEditId").value.trim()) || "";
    const payload = {
      id: editId || ("ec_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)),
      ...v,
      inPhoto: ecDraft.inPhoto || "",
      outPhoto: ecDraft.outPhoto || "",
      inDots: Array.isArray(ecDraft.inDots) ? ecDraft.inDots : [],
      outDots: Array.isArray(ecDraft.outDots) ? ecDraft.outDots : [],
      outBatches: Array.isArray(ecDraft.outBatches) ? ecDraft.outBatches.filter((b) => (Number(b.skilled) || 0) + (Number(b.helper) || 0) > 0) : [],
      updatedAt: Date.now()
    };
    const idx = state.externalCrewLogs.findIndex((x) => x.id === payload.id);
    if (idx >= 0) state.externalCrewLogs[idx] = payload;
    else state.externalCrewLogs.unshift(payload);

    laborSelectedDate = payload.date;
    if ($("laborTeamFilter") && $("laborTeamFilter").value !== "all" && $("laborTeamFilter").value !== payload.teamName) {
      $("laborTeamFilter").value = "all";
    }
    persistStateNow({ pushCloudNow: true });
    closeModal("modalExternalCrew");
    renderLaborView();
    showToast(idx >= 0 ? ("Đã cập nhật tổ " + payload.teamName) : ("Đã lưu chấm công tổ " + payload.teamName));
  }

  function getFilteredExternalCrewLogs() {
    const all = Array.isArray(state.externalCrewLogs) ? state.externalCrewLogs : [];
    const range = ($("laborRangeMode") && $("laborRangeMode").value) || "day";
    const teamF = ($("laborTeamFilter") && $("laborTeamFilter").value) || "all";
    const refDate = laborSelectedDate || todayIsoDate();
    return all.filter((e) => {
      if (teamF !== "all" && (e.teamName || "Chưa rõ tổ đội") !== teamF) return false;
      if (range === "day") return e.date === refDate;
      if (range === "7d") {
        const d0 = new Date(refDate + "T00:00:00");
        const de = new Date((e.date || refDate) + "T00:00:00");
        const diff = (d0 - de) / 86400000;
        return diff >= 0 && diff < 7;
      }
      return true;
    });
  }

  function buildExternalCrewZaloSummary() {
    const items = getFilteredExternalCrewLogs();
    const refDate = laborSelectedDate || todayIsoDate();
    const lines = ["🚌 BÁO CÁO CHẤM CÔNG TỔ CÔNG NHẬT TUYỂN NGOÀI (" + refDate + ")"];
    if (state.pdfName) lines.push("📄 Dự án: " + state.pdfName);
    lines.push("--------------------------------");
    let totSk = 0, totHp = 0, totH = 0, totOtH = 0, totPayDays = 0, totCost = 0;
    items.forEach((e, i) => {
      const m = calcExternalCrewMetrics(e);
      totSk += m.skilled; totHp += m.helper; totH += m.totalPersonHours; totOtH += m.otPersonHours;
      totPayDays += m.totalPayDays; totCost += m.totalCost;
      const batchLines = m.hasBatches
        ? ("\n   • Chia nhóm giờ vào–ra: " + m.batches.map((b) => (b.inTime || e.inTime || "07:00") + "–" + b.outTime + " [" + b.skilled + "T+" + b.helper + "P: " + formatNum(b.regHours, 1) + "h" + (b.otHours > 0 ? ("+" + formatNum(b.otHours, 1) + "h OT×" + b.otMult) : "") + "]").join(" | "))
        : ("\n   • Thời gian: " + e.inTime + "–" + e.outTime + " = " + formatNum(m.totalHoursPerPerson, 1) + "h/ng (" + formatNum(m.regH, 1) + "h thường + " + formatNum(m.otH, 1) + "h OT×" + m.otMult + ")");
      lines.push((i + 1) + ". " + e.teamName + (e.workDesc ? (" — " + e.workDesc) : "") +
        "\n   • Quân số: " + m.totalPeople + " người (" + m.skilled + " Thợ, " + m.helper + " Phụ" + (e.outCount !== null ? (", Tan ca: " + e.outCount) : "") + ")" +
        batchLines +
        "\n   • Tổng: " + formatNum(m.totalPersonHours, 1) + " giờ (" + formatNum(m.otPersonHours, 1) + "h OT) = " + formatNum(m.totalPayDays, 2) + " công lương | " + formatVnd(m.totalCost));
    });
    lines.push("--------------------------------");
    lines.push("📊 TỔNG CỘNG: " + (totSk + totHp) + " người (" + totSk + " Thợ, " + totHp + " Phụ) | Tổng giờ: " + formatNum(totH, 1) + "h (gồm " + formatNum(totOtH, 1) + "h OT) | " + formatNum(totPayDays, 2) + " công | " + formatVnd(totCost));
    return lines.join("\n");
  }

  function exportExternalCrewCsv() {
    const items = getFilteredExternalCrewLogs();
    if (!items.length) { showToast("Chưa có dữ liệu tổ tuyển ngoài trong bộ lọc hiện tại"); return; }
    const esc = (v) => '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"';
    const header = [
      "Ngày", "Tên tổ tuyển ngoài", "Công việc", "Số Thợ", "Số Phụ", "Tổng quân số", "Quân số Tan ca",
      "Giờ vào", "Giờ ra", "Nghỉ trưa (h)", "Tổng giờ/người", "Giờ thường/người", "Giờ OT/người", "Hệ số OT",
      "Tổng người-giờ", "Tổng người-giờ OT", "Tổng công thực", "Tổng công quy lương",
      "Đơn giá Thợ", "Đơn giá Phụ", "Tiền Thợ (đ)", "Tiền Phụ (đ)", "Tổng tiền (đ)", "Ghi chú"
    ];
    const rows = [header.map(esc).join(",")];
    items.forEach((e) => {
      const m = calcExternalCrewMetrics(e);
      rows.push([
        e.date, e.teamName, e.workDesc || "", m.skilled, m.helper, m.totalPeople,
        e.outCount !== null ? e.outCount : m.totalPeople,
        e.inTime, e.outTime, e.breakHours, m.totalHoursPerPerson, m.regH, m.otH, m.otMult,
        m.totalPersonHours.toFixed(1), m.otPersonHours.toFixed(1),
        m.totalActualDays.toFixed(2), m.totalPayDays.toFixed(2),
        e.skilledWage, e.helperWage, m.skilledCost, m.helperCost, m.totalCost, e.note || ""
      ].map(esc).join(","));
    });
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    deliverFileToUser(blob, "Horizon_ToTuyenNgoai_" + (laborSelectedDate || todayIsoDate()) + ".csv", "text/csv");
  }

  function renderExternalCrewBoard() {
    const board = $("externalCrewBoard");
    if (!board) return;
    const items = getFilteredExternalCrewLogs();
    const dk = laborSelectedDate || todayIsoDate();

    let totSk = 0, totHp = 0, totH = 0, totOtH = 0, totPayDays = 0, totCost = 0;
    items.forEach((e) => {
      const m = calcExternalCrewMetrics(e);
      totSk += m.skilled; totHp += m.helper; totH += m.totalPersonHours; totOtH += m.otPersonHours;
      totPayDays += m.totalPayDays; totCost += m.totalCost;
    });

    const listHtml = !items.length
      ? '<div style="text-align:center;padding:14px 10px;color:#94a3b8;font-size:12px;border:1px dashed #334155;border-radius:8px;">Chưa có chấm công tổ tuyển ngoài cho bộ lọc này. Bấm <b>➕ Chấm công tổ tuyển ngoài</b> để chụp ảnh cả tổ Vào ca / Tan ca, chấm đếm Thợ – Phụ và tính giờ OT tự động.</div>'
      : '<div class="ec-list">' + items.map((e) => {
          const m = calcExternalCrewMetrics(e);
          const inImgHtml = e.inPhoto
            ? '<img src="' + e.inPhoto + '" data-ec-zoom-in="' + escapeHtml(e.id) + '" alt="Vào ca">'
            : '<div class="ec-photo-empty">🌅</div>';
          const outImgHtml = e.outPhoto
            ? '<img src="' + e.outPhoto + '" data-ec-zoom-out="' + escapeHtml(e.id) + '" alt="Tan ca">'
            : '<div class="ec-photo-empty">🌇</div>';
          return (
            '<div class="ec-item-card">' +
              '<div class="ec-item-top">' +
                '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                  '<strong style="font-size:13px;color:#f8fafc;">🚌 ' + escapeHtml(e.teamName) + '</strong>' +
                  '<span style="font-size:11px;color:#94a3b8;">📅 ' + escapeHtml(e.date) + '</span>' +
                  '<span class="ec-pill-skilled">🔵 ' + m.skilled + ' Thợ</span>' +
                  '<span class="ec-pill-helper">🟠 ' + m.helper + ' Phụ</span>' +
                  (e.workDesc ? ('<span style="font-size:11.5px;color:#cbd5e1;">· ' + escapeHtml(e.workDesc) + '</span>') : '') +
                '</div>' +
                '<div style="display:flex;gap:5px;">' +
                  '<button type="button" data-ec-push="' + escapeHtml(e.id) + '" style="padding:3px 7px;font-size:11px;" title="Đẩy sang phiếu năng suất để chấm hiệu suất theo khối lượng">🔄 Năng suất</button>' +
                  '<button type="button" data-ec-edit="' + escapeHtml(e.id) + '" style="padding:3px 7px;font-size:11px;">✏️ Sửa / Đếm ảnh</button>' +
                  '<button type="button" class="btn-danger" data-ec-del="' + escapeHtml(e.id) + '" style="padding:3px 7px;font-size:11px;">✕</button>' +
                '</div>' +
              '</div>' +
              '<div class="ec-item-body">' +
                '<div class="ec-photo-pair">' +
                  '<div class="ec-photo-box">' + inImgHtml + '<span>Vào ' + escapeHtml(e.inTime) + ' (' + m.totalPeople + ' ng)</span></div>' +
                  '<div class="ec-photo-box">' + outImgHtml + '<span>Ra ' + escapeHtml(e.outTime) + ' (' + (e.outCount !== null ? e.outCount : m.totalPeople) + ' ng)</span></div>' +
                '</div>' +
                '<div class="ec-stats-grid">' +
                  '<div class="ec-stat-cell"><span>Tổng thời gian / người</span><strong>' + formatNum(m.totalHoursPerPerson, 1) + ' tiếng</strong><span>' + formatNum(m.regH, 1) + 'h thường + <b style="color:#fbbf24;">' + formatNum(m.otH, 1) + 'h OT</b> (×' + m.otMult + ')</span></div>' +
                  '<div class="ec-stat-cell"><span>Tổng giờ công cả tổ</span><strong style="color:#38bdf8;">' + formatNum(m.totalPersonHours, 1) + ' giờ</strong><span>Gồm ' + formatNum(m.otPersonHours, 1) + 'h tăng ca</span></div>' +
                  '<div class="ec-stat-cell"><span>Quy đổi ngày công (8h)</span><strong>' + formatNum(m.totalPayDays, 2) + ' công lương</strong><span>' + formatNum(m.totalActualDays, 2) + ' công thực tế</span></div>' +
                  '<div class="ec-stat-cell"><span>Thành tiền công nhật</span><strong style="color:#4ade80;">' + formatVnd(m.totalCost) + '</strong><span>Thợ ' + formatVnd(m.skilledCost) + ' · Phụ ' + formatVnd(m.helperCost) + '</span></div>' +
                '</div>' +
              '</div>' +
              (m.hasBatches ? (
                '<div class="ec-batch-tags">' +
                  m.batches.map((b, bi) =>
                    '<span class="ec-batch-tag">' +
                      (b.photo ? ('<img src="' + b.photo + '" data-ec-zoom-batch="' + escapeHtml(e.id) + ':' + bi + '" alt="Đợt ' + (bi + 1) + '">') : '') +
                      '⏱️ <b>' + escapeHtml(b.inTime || e.inTime || "07:00") + '–' + escapeHtml(b.outTime) + '</b>: ' +
                      (b.skilled > 0 ? ('<span style="color:#7dd3fc;">' + b.skilled + 'T</span>') : '') +
                      (b.skilled > 0 && b.helper > 0 ? '+' : '') +
                      (b.helper > 0 ? ('<span style="color:#fbbf24;">' + b.helper + 'P</span>') : '') +
                      ' (' + formatNum(b.regHours, 1) + 'h' + (b.otHours > 0 ? ('+<b style="color:#fbbf24;">' + formatNum(b.otHours, 1) + 'h OT</b>') : '') + ')' +
                      (b.note ? (' · ' + escapeHtml(b.note)) : '') +
                    '</span>'
                  ).join("") +
                '</div>'
              ) : '') +
              (e.note ? ('<div style="font-size:11.5px;color:#94a3b8;">📝 ' + escapeHtml(e.note) + '</div>') : '') +
            '</div>'
          );
        }).join("") + '</div>';

    board.innerHTML =
      '<div class="att-board-head">' +
        '<div>' +
          '<strong style="font-size:13px;">🚌 Chấm công Tổ công nhật tuyển ngoài (Đếm Thợ / Phụ từ ảnh Vào–Tan ca)</strong>' +
          '<div style="font-size:11.5px;color:#94a3b8;margin-top:2px;">' +
            'Quân số: <strong style="color:#f8fafc;">' + (totSk + totHp) + ' người</strong> (<span style="color:#7dd3fc;">' + totSk + ' Thợ</span> · <span style="color:#fbbf24;">' + totHp + ' Phụ</span>)' +
            ' · Tổng giờ: <strong style="color:#38bdf8;">' + formatNum(totH, 1) + 'h</strong>' +
            (totOtH > 0 ? (' (🌙 <strong style="color:#fbbf24;">' + formatNum(totOtH, 1) + 'h OT</strong>)') : '') +
            ' · Quy lương: <strong>' + formatNum(totPayDays, 2) + ' công</strong> · Chi phí: <strong style="color:#4ade80;">' + formatVnd(totCost) + '</strong>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:5px;flex-wrap:wrap;">' +
          '<button type="button" id="btnEcBoardAdd" class="btn-primary">➕ Chấm công tổ tuyển ngoài</button>' +
          '<button type="button" id="btnEcCopyZalo">📋 Copy Zalo tổ ngoài</button>' +
          '<button type="button" id="btnEcExportCsv">⬇️ CSV tổ ngoài</button>' +
        '</div>' +
      '</div>' +
      listHtml;

    if ($("btnEcBoardAdd")) $("btnEcBoardAdd").addEventListener("click", () => openExternalCrewModal(null));
    if ($("btnEcCopyZalo")) $("btnEcCopyZalo").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(buildExternalCrewZaloSummary()); showToast("Đã copy báo cáo tổ công nhật tuyển ngoài Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnEcExportCsv")) $("btnEcExportCsv").addEventListener("click", exportExternalCrewCsv);

    board.querySelectorAll("[data-ec-zoom-in]").forEach((img) => {
      img.addEventListener("click", () => {
        const it = (state.externalCrewLogs || []).find((x) => x.id === img.dataset.ecZoomIn);
        if (it && it.inPhoto) openPhotoViewer(it.inPhoto, "🌅 Vào ca — " + it.teamName, it.date + " · " + it.inTime + " · " + it.skilledCount + " Thợ, " + it.helperCount + " Phụ");
      });
    });
    board.querySelectorAll("[data-ec-zoom-out]").forEach((img) => {
      img.addEventListener("click", () => {
        const it = (state.externalCrewLogs || []).find((x) => x.id === img.dataset.ecZoomOut);
        if (it && it.outPhoto) openPhotoViewer(it.outPhoto, "🌇 Tan ca — " + it.teamName, it.date + " · " + it.outTime + " · Quân số tan ca: " + (it.outCount !== null ? it.outCount : (it.skilledCount + it.helperCount)));
      });
    });
    board.querySelectorAll("[data-ec-zoom-batch]").forEach((img) => {
      img.addEventListener("click", () => {
        const parts = String(img.dataset.ecZoomBatch || "").split(":");
        const it = (state.externalCrewLogs || []).find((x) => x.id === parts[0]);
        const b = it && Array.isArray(it.outBatches) ? it.outBatches[parseInt(parts[1], 10)] : null;
        if (b && b.photo) openPhotoViewer(b.photo, "🌇 Ảnh Đợt tan ca (" + b.outTime + ") — " + it.teamName, b.skilled + " Thợ · " + b.helper + " Phụ" + (b.note ? (" · " + b.note) : ""));
      });
    });
    board.querySelectorAll("[data-ec-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openExternalCrewModal(btn.dataset.ecEdit));
    });
    board.querySelectorAll("[data-ec-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!requirePerm("attendance", "xóa phiếu tổ tuyển ngoài")) return;
        const it = (state.externalCrewLogs || []).find((x) => x.id === btn.dataset.ecDel);
        if (!it) return;
        if (!window.confirm("Xóa chấm công tổ \"" + it.teamName + "\" ngày " + it.date + "?")) return;
        state.externalCrewLogs = state.externalCrewLogs.filter((x) => x.id !== it.id);
        markDirty(true);
        renderLaborView();
        showToast("Đã xóa phiếu tổ tuyển ngoài");
      });
    });
    board.querySelectorAll("[data-ec-push]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = (state.externalCrewLogs || []).find((x) => x.id === btn.dataset.ecPush);
        if (!it) return;
        const m = calcExternalCrewMetrics(it);
        const avgWage = m.totalPayDays > 0 ? Math.round(m.totalCost / m.totalPayDays) : it.skilledWage;
        openLaborModal(null, {
          date: it.date,
          team: it.teamName,
          workName: it.workDesc || ("Thi công — " + it.teamName),
          workers: m.totalPeople,
          hoursPerWorker: m.regH,
          otWorkers: m.otPeople,
          otHours: m.otH,
          otMultiplier: m.otMult,
          wagePerDay: avgWage
        });
        if ($("laborNoteInput")) $("laborNoteInput").value = "Đẩy từ tổ tuyển ngoài: " + m.skilled + " Thợ + " + m.helper + " Phụ (" + it.inTime + "–" + it.outTime + ")";
        showToast("Đã nạp tổ " + it.teamName + " sang phiếu năng suất!");
      });
    });
  }

  function renderLaborView() {
    const kpiBox = $("laborKpiStrip");
    const benchBox = $("laborTeamBench");
    const listBox = $("laborList");
    if (!kpiBox || !listBox) return;
    if (!Array.isArray(state.laborLogs)) state.laborLogs = [];
    if (!laborSelectedDate) laborSelectedDate = todayIsoDate();
    if ($("laborDateInput") && $("laborDateInput").value !== laborSelectedDate) {
      $("laborDateInput").value = laborSelectedDate;
    }

    const teamSel = $("laborTeamFilter");
    if (teamSel) {
      const curTeam = teamSel.value || "all";
      const allTeams = Array.from(new Set([
        ...state.laborLogs.map((l) => (l.team && l.team.trim()) ? l.team.trim() : "Chưa rõ tổ đội"),
        ...(state.workerDirectory || []).map((w) => (w.team && w.team.trim()) ? w.team.trim() : "Chưa rõ tổ đội"),
        ...(state.externalCrewLogs || []).map((e) => (e.teamName && e.teamName.trim()) ? e.teamName.trim() : "Chưa rõ tổ đội")
      ])).sort();
      teamSel.innerHTML = '<option value="all">Tất cả tổ đội</option>' +
        allTeams.map((t) => '<option value="' + escapeHtml(t) + '"' + (curTeam === t ? " selected" : "") + '>' + escapeHtml(t) + '</option>').join("");
    }

    const sum = getLaborSummary();
    // v2.0.25: Also aggregate External Crew & Daily Attendance so top KPI cards ALWAYS update immediately on PC & Phone
    const ecItems = getFilteredExternalCrewLogs();
    let ecDays = 0, ecPayDays = 0, ecOtH = 0, ecCost = 0, ecOtCost = 0, ecPeople = 0;
    ecItems.forEach((e) => {
      const m = calcExternalCrewMetrics(e);
      ecDays += m.totalActualDays;
      ecPayDays += m.totalPayDays;
      ecOtH += m.otPersonHours;
      ecCost += m.totalCost;
      ecOtCost += m.otCost;
      ecPeople += m.totalPeople;
    });
    const attDay = ensureAttendanceDay(laborSelectedDate);
    let attPayDays = 0, attOtH = 0, attCost = 0, attPresent = 0;
    (state.workerDirectory || []).forEach((w) => {
      const rec = attDay && attDay.records ? attDay.records[w.id] : null;
      if (rec && rec.status !== "absent") {
        const p = calcWorkerDayPay(w, rec);
        attPresent++;
        attPayDays += p.payDays;
        attOtH += p.otHours;
        attCost += p.payVnd;
      }
    });

    const grandActualDays = sum.totalManDays + ecDays + attPayDays;
    const grandPayDays = sum.totalPayManDays + ecPayDays + attPayDays;
    const grandOtH = sum.totalOtHours + ecOtH + attOtH;
    const grandCost = sum.totalCost + ecCost + attCost;
    const grandOtCost = sum.totalOtCost + ecOtCost;
    const grandPeople = sum.totalWorkers + ecPeople + attPresent;

    const effValText = sum.avgEff !== null ? (Math.round(sum.avgEff) + "%") : "—";
    const effCls = sum.avgEff === null ? "" : (sum.avgEff >= 105 ? "kpi-good" : (sum.avgEff >= 90 ? "kpi-ok" : (sum.avgEff >= 75 ? "kpi-warn" : "kpi-bad")));
    const effSub = sum.avgEff === null ? "Nhập định mức ở phiếu KL để chấm điểm" : (sum.avgEff >= 105 ? "🟢 Vượt định mức chung" : (sum.avgEff >= 90 ? "🔵 Sử dụng công hiệu quả" : (sum.avgEff >= 75 ? "🟡 Dưới chuẩn — cần rà soát" : "🔴 Lãng phí công cao")));
    const otKpiSub = grandOtH > 0
      ? ("🌙 " + formatNum(grandOtH, 1) + "h OT · Quy lương: " + formatNum(grandPayDays, 2) + " công (" + formatNum(grandPeople, 0) + " người)")
      : (formatNum(grandPeople, 0) + " lượt người · " + ecItems.length + " tổ ngoài · " + sum.count + " phiếu KL");
    const costKpiSub = grandOtCost > 0
      ? ("Trong đó OT: " + formatVnd(grandOtCost))
      : ("Tổ ngoài: " + formatVnd(ecCost) + " · Danh bạ: " + formatVnd(attCost));

    kpiBox.innerHTML =
      '<div class="kpi-card">' +
        '<span class="kpi-label">👷 Tổng ngày công (8h)</span>' +
        '<span class="kpi-val kpi-ok">' + formatNum(grandActualDays, 2) + ' công</span>' +
        '<span class="kpi-sub">' + escapeHtml(otKpiSub) + '</span>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<span class="kpi-label">⚡ Hiệu suất công nhân TB</span>' +
        '<span class="kpi-val ' + effCls + '">' + effValText + '</span>' +
        '<span class="kpi-sub">' + escapeHtml(effSub) + '</span>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<span class="kpi-label">💰 Chi phí công nhật (gồm OT)</span>' +
        '<span class="kpi-val">' + formatVnd(grandCost) + '</span>' +
        '<span class="kpi-sub">' + escapeHtml(costKpiSub) + '</span>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<span class="kpi-label">📊 Đạt / Chưa đạt định mức</span>' +
        '<span class="kpi-val"><span class="kpi-good">' + sum.goodCount + '</span> / <span class="kpi-bad">' + sum.lowCount + '</span></span>' +
        '<span class="kpi-sub">Đạt ≥90% vs &lt;90% định mức</span>' +
      '</div>';

    renderAttendanceBoard();
    renderExternalCrewBoard();

    if (benchBox) {
      if (sum.teams.length === 0) {
        benchBox.style.display = "none";
      } else {
        benchBox.style.display = "flex";
        benchBox.innerHTML =
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:12.5px;">🏆 So sánh hiệu quả sử dụng nhân công theo tổ đội</strong>' +
            '<small style="color:#94a3b8;">Mục tiêu chuẩn: 100% định mức</small>' +
          '</div>' +
          sum.teams.map((t) => {
            const pct = t.avgEff !== null ? Math.round(t.avgEff) : null;
            const barW = pct !== null ? Math.max(4, Math.min(100, Math.round((pct / 130) * 100))) : 0;
            const barCol = pct === null ? "#64748b" : (pct >= 105 ? "#22c55e" : (pct >= 90 ? "#38bdf8" : (pct >= 75 ? "#f59e0b" : "#ef4444")));
            const otTxt = t.otHours > 0 ? (" · 🌙 " + formatNum(t.otHours, 1) + "h OT") : "";
            return '<div class="labor-bench-row">' +
              '<div class="labor-bench-head">' +
                '<span><strong>' + escapeHtml(t.team) + '</strong> (' + formatNum(t.manDays, 2) + ' công' + otTxt + ' · ' + formatVnd(t.cost) + ')</span>' +
                '<strong style="color:' + barCol + ';">' + (pct !== null ? (pct + "% định mức") : "Chưa có định mức") + '</strong>' +
              '</div>' +
              '<div class="prog-track"><div class="prog-fill" style="width:' + barW + '%;background:' + barCol + ';"></div></div>' +
            '</div>';
          }).join("");
      }
    }

    if (sum.items.length === 0) {
      const rangeLabel = ($("laborRangeMode") && $("laborRangeMode").value === "day") ? ("ngày " + formatViDate(laborSelectedDate)) : "bộ lọc hiện tại";
      listBox.innerHTML =
        '<div class="empty-panel-state">' +
          '<strong>Chưa có bản ghi công nhật nào cho ' + escapeHtml(rangeLabel) + '</strong>' +
          '<span>Bấm <b>➕ Chấm công nhật</b> để nhập số công nhân, giờ làm, giờ tăng ca (hệ số tùy chỉnh) và khối lượng hoàn thành trong ngày — hệ thống sẽ tự tính năng suất (KL/công), % hiệu suất và đơn giá nhân công thực tế.</span>' +
        '</div>';
      return;
    }

    listBox.innerHTML = sum.items.map((l) => {
      const m = calcLaborMetrics(l);
      const effBadgeText = m.efficiencyPct !== null ? (Math.round(m.efficiencyPct) + "% · " + m.grade) : m.grade;
      const linkedTask = l.taskId ? (state.progressTasks || []).find((x) => x.id === l.taskId) : null;
      const otBadge = m.otTotalHours > 0
        ? '<span class="ot-badge">🌙 OT: ' + formatNum(m.otWorkers, 1) + ' thợ × ' + formatNum(m.otHoursPerWorker, 1) + 'h (×' + formatNum(m.otMultiplier, 2) + ')</span>'
        : "";
      return '<div class="labor-card" style="border-left-color:' + m.borderColor + ';">' +
        '<div class="labor-card-top">' +
          '<div class="labor-card-title">' +
            escapeHtml(l.workName) +
            (l.costType === "rework" ? '<span class="cost-type-badge cost-type-rework">🔧 Phát sinh / Sửa lỗi</span>' : '<span class="cost-type-badge cost-type-prod">🏗️ Sản lượng chính</span>') +
            (linkedTask ? '<span class="doc-badge is-cloud">📊 ' + escapeHtml(linkedTask.name) + '</span>' : "") +
            otBadge +
          '</div>' +
          '<span class="status-pill ' + m.gradeClass + '">' + escapeHtml(effBadgeText) + '</span>' +
        '</div>' +
        '<div class="labor-meta-row">' +
          '<span>📅 ' + formatViDate(l.date) + '</span>' +
          '<span>👷 <strong>' + escapeHtml(l.team || "Chưa rõ tổ đội") + '</strong></span>' +
          '<span>👥 Thường: ' + formatNum(m.workers, 1) + ' thợ × ' + formatNum(m.hoursPerWorker, 1) + 'h (' + formatNum(m.regularManDays, 2) + ' công)' +
            (m.otTotalHours > 0 ? (' + OT: ' + formatNum(m.otRawManDays, 2) + ' công thực / <strong>' + formatNum(m.otPayManDays, 2) + ' công lương</strong>') : '') + '</span>' +
        '</div>' +
        '<div class="labor-metrics-grid">' +
          '<div class="labor-metric-cell"><span>KL hoàn thành</span><strong>' + formatNum(m.qtyDone, 2) + ' ' + escapeHtml(l.unit) + '</strong></div>' +
          '<div class="labor-metric-cell"><span>Năng suất thực tế</span><strong style="color:#38bdf8;">' + formatNum(m.actualProd, 2) + ' ' + escapeHtml(l.unit) + '/công</strong></div>' +
          '<div class="labor-metric-cell"><span>Định mức chuẩn</span><strong>' + (m.norm > 0 ? (formatNum(m.norm, 2) + " " + escapeHtml(l.unit) + "/công") : "Chưa đặt") + '</strong></div>' +
          '<div class="labor-metric-cell"><span>Tổng chi phí' + (m.otCost > 0 ? ' (OT: ' + formatVnd(m.otCost) + ')' : '') + '</span><strong>' + formatVnd(m.totalCost) + '</strong></div>' +
          '<div class="labor-metric-cell"><span>Đơn giá NC thực tế</span><strong style="color:#fbbf24;">' + (m.qtyDone > 0 && m.totalCost > 0 ? (formatVnd(m.unitLaborCost) + "/" + escapeHtml(l.unit)) : "—") + '</strong></div>' +
        '</div>' +
        (l.note ? '<div style="font-size:11.5px;color:#94a3b8;">📝 ' + escapeHtml(l.note) + '</div>' : "") +
        '<div class="labor-card-actions">' +
          '<button type="button" data-labor-dup="' + escapeHtml(l.id) + '" title="Nhân bản sang ngày đang chọn">📄 Nhân bản</button>' +
          '<button type="button" data-labor-edit="' + escapeHtml(l.id) + '">✏️ Sửa</button>' +
          '<button type="button" class="btn-danger" data-labor-del="' + escapeHtml(l.id) + '">🗑️</button>' +
        '</div>' +
      '</div>';
    }).join("");

    listBox.querySelectorAll("[data-labor-dup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const src = state.laborLogs.find((x) => x.id === btn.dataset.laborDup);
        if (!src) return;
        openLaborModal(null, {
          date: laborSelectedDate || todayIsoDate(),
          team: src.team,
          taskId: src.taskId,
          workName: src.workName,
          workers: src.workers,
          hoursPerWorker: src.hoursPerWorker,
          otWorkers: src.otWorkers,
          otHours: src.otHours,
          otMultiplier: src.otMultiplier,
          wagePerDay: src.wagePerDay,
          unit: src.unit,
          normPerManDay: src.normPerManDay
        });
      });
    });

    listBox.querySelectorAll("[data-labor-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openLaborModal(btn.dataset.laborEdit));
    });

    listBox.querySelectorAll("[data-labor-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!window.confirm("Xóa bản ghi công nhật này?")) return;
        state.laborLogs = state.laborLogs.filter((x) => x.id !== btn.dataset.laborDel);
        markDirty(true);
        renderLaborView();
      });
    });
  }

  function updateLaborLivePreview() {
    const box = $("laborLivePreview");
    if (!box) return;
    const rawHours = $("laborHoursInput").value;
    const rawOtMult = $("laborOtMultInput") ? $("laborOtMultInput").value : "1.5";
    const m = calcLaborMetrics({
      workers: parseFloat($("laborWorkersInput").value) || 0,
      hoursPerWorker: rawHours === "" ? 8 : (parseFloat(rawHours) || 0),
      otWorkers: $("laborOtWorkersInput") ? (parseFloat($("laborOtWorkersInput").value) || 0) : 0,
      otHours: $("laborOtHoursInput") ? (parseFloat($("laborOtHoursInput").value) || 0) : 0,
      otMultiplier: rawOtMult === "" ? 1.5 : (parseFloat(rawOtMult) || 0),
      wagePerDay: parseFloat($("laborWageInput").value) || 0,
      qtyDone: parseFloat($("laborQtyDoneInput").value) || 0,
      normPerManDay: parseFloat($("laborNormInput").value) || 0
    });
    document.querySelectorAll(".ot-preset-btn[data-ot-mult]").forEach((btn) => {
      btn.classList.toggle("is-active", Math.abs((parseFloat(btn.dataset.otMult) || 0) - m.otMultiplier) < 0.001);
    });
    const unit = $("laborUnitInput").value || "m²";
    const effColor = m.efficiencyPct === null ? "#94a3b8" : m.borderColor;
    const otLine = m.otTotalHours > 0
      ? ('<div>🌙 Tăng ca (×' + formatNum(m.otMultiplier, 2) + '): <strong style="color:#fcd34d;">' + formatNum(m.otPayManDays, 2) + ' công lương</strong> (' + formatVnd(m.otCost) + ')</div>')
      : ('<div>Tổng chi phí ngày công: <strong>' + formatVnd(m.totalCost) + '</strong></div>');
    box.innerHTML =
      '<div>Công thực tế: <strong style="color:#38bdf8;">' + formatNum(m.manDays, 2) + ' công</strong> (' + formatNum(m.totalHours, 1) + 'h' + (m.otTotalHours > 0 ? (' · Lương: ' + formatNum(m.payManDays, 2) + 'c') : '') + ')</div>' +
      '<div>Năng suất thực tế: <strong>' + formatNum(m.actualProd, 2) + ' ' + escapeHtml(unit) + '/công</strong></div>' +
      '<div>Hiệu suất định mức: <strong style="color:' + effColor + ';">' + (m.efficiencyPct !== null ? (Math.round(m.efficiencyPct) + "% (" + m.grade + ")") : "Chưa đặt định mức") + '</strong></div>' +
      otLine +
      '<div style="grid-column:1 / -1;">Tổng chi phí: <strong>' + formatVnd(m.totalCost) + '</strong> · Đơn giá NC thực tế: <strong style="color:#fbbf24;">' + (m.qtyDone > 0 && m.totalCost > 0 ? (formatVnd(m.unitLaborCost) + "/" + escapeHtml(unit)) : "—") + '</strong></div>';
  }

  function openLaborModal(editId, prefill) {
    const taskSel = $("laborTaskLinkSelect");
    if (taskSel) {
      taskSel.innerHTML = '<option value="">-- Không liên kết hạng mục tiến độ --</option>' +
        (state.progressTasks || []).map((t) =>
          '<option value="' + escapeHtml(t.id) + '">' + escapeHtml(t.name) + ' (' + (t.progress || 0) + '% · ' + escapeHtml(t.unit || "m²") + ')</option>'
        ).join("");
    }
    const existing = editId ? (state.laborLogs || []).find((x) => x.id === editId) : null;
    const pf = prefill || {};
    $("modalLaborTitle").textContent = existing ? "✏️ Sửa phiếu công nhật" : "👷 Chấm công nhật & Đánh giá hiệu suất";
    $("laborEditId").value = existing ? existing.id : "";
    $("laborItemDateInput").value = existing ? existing.date : (pf.date || laborSelectedDate || todayIsoDate());
    $("laborTeamInput").value = existing ? existing.team : (pf.team || "");
    $("laborTaskLinkSelect").value = existing ? (existing.taskId || "") : (pf.taskId || "");
    populateLaborNormPresets();
    if ($("laborCostTypeSelect")) $("laborCostTypeSelect").value = existing ? (existing.costType || "production") : (pf.costType || "production");
    $("laborWorkNameInput").value = existing ? existing.workName : (pf.workName || "");
    $("laborNormPreset").value = pf.normRefId || "";
    const refHint = pf.normRefId ? LABOR_NORM_REFS.find((x) => x.id === pf.normRefId) : null;
    if ($("laborNormHint")) {
      $("laborNormHint").textContent = refHint
        ? ("[" + refHint.code + "] Hao phí chuẩn: " + refHint.manDaysPerUnit + " (" + refHint.refNote + ")")
        : "Quy đổi từ định mức dự toán cơ bản TT 38/2026/TT-BXD (có thể chỉnh tay theo điều kiện hiện trường).";
    }
    $("laborWorkersInput").value = existing ? existing.workers : (pf.workers || 4);
    $("laborHoursInput").value = existing ? existing.hoursPerWorker : (pf.hoursPerWorker !== undefined ? pf.hoursPerWorker : 8);
    if ($("laborOtWorkersInput")) $("laborOtWorkersInput").value = existing && existing.otWorkers ? existing.otWorkers : (pf.otWorkers ? pf.otWorkers : "");
    if ($("laborOtHoursInput")) $("laborOtHoursInput").value = existing ? (existing.otHours || 0) : (pf.otHours || 0);
    if ($("laborOtMultInput")) $("laborOtMultInput").value = existing && existing.otMultiplier !== undefined ? existing.otMultiplier : (pf.otMultiplier !== undefined ? pf.otMultiplier : 1.5);
    $("laborWageInput").value = existing ? existing.wagePerDay : (pf.wagePerDay !== undefined ? pf.wagePerDay : 550000);
    $("laborQtyDoneInput").value = existing ? existing.qtyDone : "";
    $("laborUnitInput").value = existing ? (existing.unit || "m²") : (pf.unit || "m²");
    $("laborNormInput").value = existing && existing.normPerManDay ? existing.normPerManDay : (pf.normPerManDay || "");
    $("laborNoteInput").value = existing ? (existing.note || "") : "";
    const syncRow = $("laborSyncTaskRow");
    if (syncRow) syncRow.style.display = existing ? "none" : "flex";
    if ($("chkLaborSyncTask")) $("chkLaborSyncTask").checked = !existing && !!$("laborTaskLinkSelect").value;
    updateLaborLivePreview();
    openModal("modalLaborItem");
  }

  function saveLaborModal() {
    const workName = ($("laborWorkNameInput").value || "").trim();
    const team = ($("laborTeamInput").value || "").trim();
    if (!workName) { showToast("Vui lòng nhập công việc hoàn thành"); return; }
    if (!team) { showToast("Vui lòng nhập tên tổ đội / nhóm thợ"); return; }
    if (!Array.isArray(state.laborLogs)) state.laborLogs = [];
    const editId = ($("laborEditId").value || "").trim();
    const rawHours = $("laborHoursInput").value;
    const rawOtMult = $("laborOtMultInput") ? $("laborOtMultInput").value : "1.5";
    const otHours = $("laborOtHoursInput") ? Math.max(0, Math.min(16, parseFloat($("laborOtHoursInput").value) || 0)) : 0;
    const otWorkers = otHours > 0 && $("laborOtWorkersInput") ? Math.max(0, parseFloat($("laborOtWorkersInput").value) || 0) : 0;
    const payload = {
      id: editId || ("lb_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6)),
      date: $("laborItemDateInput").value || todayIsoDate(),
      team,
      taskId: $("laborTaskLinkSelect").value || "",
      costType: ($("laborCostTypeSelect") && $("laborCostTypeSelect").value === "rework") ? "rework" : "production",
      workName,
      workers: Math.max(0.5, parseFloat($("laborWorkersInput").value) || 1),
      hoursPerWorker: Math.max(0, Math.min(24, rawHours === "" ? 8 : (parseFloat(rawHours) || 0))),
      otWorkers,
      otHours,
      otMultiplier: Math.max(0, rawOtMult === "" ? 1.5 : (parseFloat(rawOtMult) || 0)),
      wagePerDay: Math.max(0, parseFloat($("laborWageInput").value) || 0),
      qtyDone: Math.max(0, parseFloat($("laborQtyDoneInput").value) || 0),
      unit: $("laborUnitInput").value || "m²",
      normPerManDay: Math.max(0, parseFloat($("laborNormInput").value) || 0),
      note: ($("laborNoteInput").value || "").trim(),
      updatedAt: Date.now()
    };
    const idx = state.laborLogs.findIndex((x) => x.id === payload.id);
    if (idx >= 0) {
      state.laborLogs[idx] = payload;
    } else {
      state.laborLogs.unshift(payload);
      if (payload.taskId && payload.qtyDone > 0 && $("chkLaborSyncTask") && $("chkLaborSyncTask").checked) {
        const t = (state.progressTasks || []).find((x) => x.id === payload.taskId);
        if (t) {
          t.doneQty = Number(((Number(t.doneQty) || 0) + payload.qtyDone).toFixed(2));
          if (t.planQty > 0) {
            t.progress = Math.min(100, Math.round((t.doneQty / t.planQty) * 100));
          }
          if (t.progress >= 100) t.status = "Đã hoàn thành";
          else if (t.status === "Đang chờ") t.status = "Đang làm";
          t.updatedAt = Date.now();
          syncTaskBackToLayer(t);
        }
      }
    }
    laborSelectedDate = payload.date;
    if ($("laborTeamFilter") && $("laborTeamFilter").value !== "all" && $("laborTeamFilter").value !== payload.team) {
      $("laborTeamFilter").value = "all";
    }
    persistStateNow({ pushCloudNow: true });
    closeModal("modalLaborItem");
    renderLaborView();
    showToast(idx >= 0 ? "Đã cập nhật phiếu công nhật" : "Đã lưu công nhật & chấm hiệu suất");
  }

  function buildLaborZaloSummary() {
    const range = ($("laborRangeMode") && $("laborRangeMode").value) || "day";
    const refDate = laborSelectedDate || todayIsoDate();
    const sum = getLaborSummary();
    const scopeLabel = range === "day" ? ("NGÀY " + formatViDate(refDate)) : (range === "7d" ? ("7 NGÀY ĐẾN " + formatViDate(refDate)) : "TOÀN DỰ ÁN");
    const otHead = sum.totalOtHours > 0
      ? (" | 🌙 OT: " + formatNum(sum.totalOtHours, 1) + "h (" + formatVnd(sum.totalOtCost) + ")")
      : "";
    const lines = [
      "👷 BÁO CÁO CÔNG NHẬT & HIỆU SUẤT — " + scopeLabel,
      state.pdfName ? ("📄 Bản vẽ: " + state.pdfName) : "📄 Dự án Horizon",
      "👥 Tổng công thực: " + formatNum(sum.totalManDays, 2) + " công (Quy lương: " + formatNum(sum.totalPayManDays, 2) + " công) | 💰 " + formatVnd(sum.totalCost) + otHead,
      "⚡ Hiệu suất TB: " + (sum.avgEff !== null ? (Math.round(sum.avgEff) + "% định mức (Đạt: " + sum.goodCount + " | Chưa đạt: " + sum.lowCount + ")") : "Chưa đặt định mức"),
      "--------------------------------"
    ];
    for (const l of sum.items) {
      const m = calcLaborMetrics(l);
      const effTxt = m.efficiencyPct !== null ? (" → " + Math.round(m.efficiencyPct) + "% (" + m.grade + ")") : "";
      const costTxt = (m.qtyDone > 0 && m.totalCost > 0) ? (" | ĐG: " + formatVnd(m.unitLaborCost) + "/" + l.unit) : "";
      const otTxt = m.otTotalHours > 0
        ? (" + OT " + formatNum(m.otWorkers, 1) + " thợ × " + formatNum(m.otHoursPerWorker, 1) + "h (×" + formatNum(m.otMultiplier, 2) + ")")
        : "";
      lines.push("● [" + l.team + "] " + l.workName + " (" + formatViDate(l.date) + ")");
      lines.push("  • " + formatNum(m.workers, 1) + " thợ × " + formatNum(m.hoursPerWorker, 1) + "h" + otTxt + " = " + formatNum(m.manDays, 2) + " công thực (" + formatNum(m.payManDays, 2) + " công lương) | KL: " + formatNum(m.qtyDone, 2) + " " + l.unit);
      lines.push("  • Năng suất: " + formatNum(m.actualProd, 2) + " " + l.unit + "/công" + (m.norm > 0 ? (" (ĐM: " + formatNum(m.norm, 2) + ")") : "") + effTxt + costTxt);
      if (l.note) lines.push("  • Ghi chú: " + l.note);
    }
    return lines.join("\n");
  }

  function exportLaborCsv() {
    const items = getFilteredLaborLogs();
    const header = [
      "Ngày", "Tổ đội", "Công việc", "Số CN", "Giờ thường/CN", "Công thường (8h)",
      "Số CN tăng ca", "Giờ OT/CN", "Hệ số OT", "Tổng giờ OT", "Công OT quy lương",
      "Tổng công thực (8h)", "Tổng công quy lương", "KL hoàn thành", "Đơn vị",
      "Năng suất (KL/công thực)", "Định mức (/công)", "Hiệu suất (%)", "Đánh giá",
      "Tiền tăng ca (đ)", "Tổng chi phí công nhật (đ)", "Đơn giá NC thực tế (đ/ĐV)", "Ghi chú"
    ];
    const rows = items.map((l) => {
      const m = calcLaborMetrics(l);
      return [
        l.date, l.team, l.workName, m.workers, m.hoursPerWorker, Number(m.regularManDays.toFixed(2)),
        m.otWorkers, m.otHoursPerWorker, m.otTotalHours > 0 ? m.otMultiplier : "", Number(m.otTotalHours.toFixed(2)), Number(m.otPayManDays.toFixed(2)),
        Number(m.manDays.toFixed(2)), Number(m.payManDays.toFixed(2)), m.qtyDone, l.unit,
        Number(m.actualProd.toFixed(2)), m.norm || "", m.efficiencyPct !== null ? Math.round(m.efficiencyPct) : "", m.grade,
        Math.round(m.otCost), Math.round(m.totalCost), m.qtyDone > 0 ? Math.round(m.unitLaborCost) : "", l.note || ""
      ];
    });
    const csv = [header].concat(rows).map((r) => r.map(csvEscape).join(",")).join("\r\n");
    downloadCsvText(csv, "horizon_cong_nhat_" + (laborSelectedDate || todayIsoDate()) + ".csv");
  }

  // =========================================================================
  // 10. S PEN SETTINGS & LIVE TEST BOX
  // =========================================================================
  function updateSpenBadge() {
    const dot = $("spenDot");
    const lbl = $("spenBtnLabel");
    if (state.spen.preset === "spen") {
      dot.className = "status-dot dot-spen";
      lbl.textContent = "✒️ S Pen BẬT";
    } else if (state.spen.preset === "touch_pc") {
      dot.className = "status-dot dot-touch";
      lbl.textContent = "📱 Tay/PC";
    } else {
      dot.className = detectedPen ? "status-dot dot-spen" : "status-dot dot-auto";
      lbl.textContent = detectedPen ? "✒️ Tự động (Bút)" : "✒️ Tự động";
    }
  }

  function updateSpenUiFromState() {
    document.querySelectorAll("[data-spen-preset]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.spenPreset === state.spen.preset);
    });
    $("chkOnlyPen").checked = !!state.spen.onlyPenDraw;
    $("chkAirView").checked = !!state.spen.airView;
    $("chkPressureSmooth").checked = !!state.spen.pressureSmooth;
    $("selBarrelAction").value = state.spen.barrelAction || "ortho90";
    $("selAimMode").value = state.spen.aimMode || "auto";
    updateSpenBadge();
  }

  function initSpenTestPad() {
    const pad = $("spenTestPad");
    const ctx = pad.getContext("2d");
    let drawing = false;
    let last = null;

    const clearPad = () => {
      ctx.fillStyle = "#0b1220";
      ctx.fillRect(0, 0, pad.width, pad.height);
      ctx.fillStyle = "#64748b";
      ctx.font = "12px sans-serif";
      ctx.fillText("Rê hoặc chấm bút S Pen / ngón tay / chuột vào đây để kiểm tra cảm biến", 14, 24);
    };
    clearPad();
    $("btnClearTestPad").addEventListener("click", clearPad);

    const updateTelemetry = (e, coalCount) => {
      const pPct = Math.round((e.pressure || 0) * 100);
      $("testPtrType").textContent = e.pointerType || "unknown";
      $("testPressure").textContent = pPct + "%";
      $("testBarrel").textContent = (((e.buttons || 0) & 32) === 32 || e.button === 5) ? "ĐANG GIỮ" : "Không";
      $("testCoalesced").textContent = String(coalCount);
      $("testPressureBar").style.width = Math.max(0, Math.min(100, pPct)) + "%";
    };

    const padPt = (e) => {
      const r = pad.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (pad.width / r.width), y: (e.clientY - r.top) * (pad.height / r.height) };
    };

    pad.addEventListener("pointerdown", (e) => {
      drawing = true;
      last = padPt(e);
      if (e.pointerType === "pen") { detectedPen = true; updateSpenBadge(); }
      updateTelemetry(e, 1);
    });
    pad.addEventListener("pointermove", (e) => {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      updateTelemetry(e, evs.length);
      if (!drawing || !last) return;
      for (const ev of evs) {
        const pt = padPt(ev);
        ctx.strokeStyle = ev.pointerType === "pen" ? "#22c55e" : "#38bdf8";
        ctx.lineWidth = Math.max(1.5, (ev.pressure || 0.4) * 10);
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
        last = pt;
      }
    });
    pad.addEventListener("pointerup", () => { drawing = false; last = null; });
    pad.addEventListener("pointercancel", () => { drawing = false; last = null; });
  }

  // =========================================================================
  // 10B. SUPABASE CLOUD SYNC (ZERO-SDK REST RPC + STORAGE)
  // =========================================================================
  const SUPABASE_SETUP_SQL = "-- ============================================================================\n-- Horizon PDF Vector v2.0.7 — Supabase Cloud Sync Setup (Chay 1 lan trong SQL Editor)\n-- ============================================================================\n\n-- 1. Bang luu rieng tung ban ve PDF theo ma phong (room_key)\ncreate table if not exists public.horizon_workspaces (\n  room_key text not null,\n  pdf_key text not null,\n  pdf_name text not null default '',\n  state_json jsonb not null,\n  checkpoints_json jsonb not null default '[]'::jsonb,\n  pdf_storage_path text,\n  updated_at timestamptz not null default now(),\n  updated_by text not null default '',\n  primary key (room_key, pdf_key)\n);\n\n-- Bat RLS va chan truy van bang truc tiep tu anon (chi cho phep qua 3 ham RPC co room_key)\nalter table public.horizon_workspaces enable row level security;\nrevoke all on public.horizon_workspaces from anon, authenticated;\n\n-- 2. RPC: Lay danh sach ban ve thuoc dung ma phong (room_key)\ncreate or replace function public.horizon_list_docs(p_room_key text)\nreturns table (\n  pdf_key text,\n  pdf_name text,\n  state_json jsonb,\n  checkpoints_json jsonb,\n  pdf_storage_path text,\n  updated_at timestamptz,\n  updated_by text\n)\nlanguage plpgsql\nsecurity definer\nset search_path = public\nas $$\nbegin\n  if p_room_key is null or length(trim(p_room_key)) < 4 then\n    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';\n  end if;\n  return query\n    select\n      w.pdf_key,\n      w.pdf_name,\n      w.state_json,\n      w.checkpoints_json,\n      w.pdf_storage_path,\n      w.updated_at,\n      w.updated_by\n    from public.horizon_workspaces w\n    where w.room_key = trim(p_room_key)\n    order by w.updated_at desc;\nend;\n$$;\n\n-- 3. RPC: Luu / cap nhat ban ve cua dung ma phong\ncreate or replace function public.horizon_upsert_doc(\n  p_room_key text,\n  p_pdf_key text,\n  p_pdf_name text,\n  p_state_json jsonb,\n  p_checkpoints_json jsonb default '[]'::jsonb,\n  p_pdf_storage_path text default null,\n  p_updated_by text default ''\n)\nreturns timestamptz\nlanguage plpgsql\nsecurity definer\nset search_path = public\nas $$\ndeclare\n  v_now timestamptz := now();\nbegin\n  if p_room_key is null or length(trim(p_room_key)) < 4 then\n    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';\n  end if;\n  if p_pdf_key is null or length(trim(p_pdf_key)) = 0 then\n    raise exception 'Thieu pdf_key';\n  end if;\n\n  insert into public.horizon_workspaces (\n    room_key, pdf_key, pdf_name, state_json, checkpoints_json,\n    pdf_storage_path, updated_at, updated_by\n  ) values (\n    trim(p_room_key),\n    trim(p_pdf_key),\n    coalesce(p_pdf_name, ''),\n    p_state_json,\n    coalesce(p_checkpoints_json, '[]'::jsonb),\n    p_pdf_storage_path,\n    v_now,\n    coalesce(p_updated_by, '')\n  )\n  on conflict (room_key, pdf_key) do update set\n    pdf_name = excluded.pdf_name,\n    state_json = excluded.state_json,\n    checkpoints_json = excluded.checkpoints_json,\n    pdf_storage_path = coalesce(excluded.pdf_storage_path, horizon_workspaces.pdf_storage_path),\n    updated_at = v_now,\n    updated_by = excluded.updated_by;\n\n  return v_now;\nend;\n$$;\n\n-- 4. RPC: Xoa mot ban ve thuoc dung ma phong\ncreate or replace function public.horizon_delete_doc(\n  p_room_key text,\n  p_pdf_key text\n)\nreturns boolean\nlanguage plpgsql\nsecurity definer\nset search_path = public\nas $$\nbegin\n  if p_room_key is null or length(trim(p_room_key)) < 4 then\n    raise exception 'Ma phong dong bo (room_key) phai tu 4 ky tu tro len';\n  end if;\n  delete from public.horizon_workspaces\n  where room_key = trim(p_room_key) and pdf_key = trim(p_pdf_key);\n  return true;\nend;\n$$;\n\ngrant execute on function public.horizon_list_docs(text) to anon, authenticated;\ngrant execute on function public.horizon_upsert_doc(text, text, text, jsonb, jsonb, text, text) to anon, authenticated;\ngrant execute on function public.horizon_delete_doc(text, text) to anon, authenticated;\n\n-- 5. Storage Bucket luu file PDF goc (tuy chon dong bo PDF giua cac may)\ninsert into storage.buckets (id, name, public)\nvalues ('horizon-pdfs', 'horizon-pdfs', false)\non conflict (id) do nothing;\n\ndrop policy if exists \"horizon_pdfs_select\" on storage.objects;\ncreate policy \"horizon_pdfs_select\" on storage.objects\n  for select to anon, authenticated\n  using (bucket_id = 'horizon-pdfs');\n\ndrop policy if exists \"horizon_pdfs_insert\" on storage.objects;\ncreate policy \"horizon_pdfs_insert\" on storage.objects\n  for insert to anon, authenticated\n  with check (bucket_id = 'horizon-pdfs');\n\ndrop policy if exists \"horizon_pdfs_update\" on storage.objects;\ncreate policy \"horizon_pdfs_update\" on storage.objects\n  for update to anon, authenticated\n  using (bucket_id = 'horizon-pdfs')\n  with check (bucket_id = 'horizon-pdfs');\n\ndrop policy if exists \"horizon_pdfs_delete\" on storage.objects;\ncreate policy \"horizon_pdfs_delete\" on storage.objects\n  for delete to anon, authenticated\n  using (bucket_id = 'horizon-pdfs');\n";

  function detectDeviceLabel() {
    const ua = (navigator.userAgent || "").toLowerCase();
    if (/iphone/.test(ua)) return "iPhone";
    if (/ipad/.test(ua)) return "iPad";
    if (/sm-n97|note 10|note10/.test(ua)) return "Galaxy Note 10+";
    if (/android/.test(ua)) return "Android";
    if (/windows/.test(ua)) return "PC Windows";
    if (/macintosh|mac os/.test(ua)) return "Mac";
    return "Thiết bị web";
  }

  function defaultCloudCfg() {
    return {
      enabled: false,
      url: "",
      anonKey: "",
      roomKey: "",
      deviceName: detectDeviceLabel(),
      autoSync: true,
      syncPdf: true,
      lastSyncAt: 0
    };
  }

  function loadCloudCfg() {
    try {
      const raw = safeLsGet(LS_CLOUD_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === "object") {
          cloudCfg = Object.assign(defaultCloudCfg(), obj);
          return cloudCfg;
        }
      }
    } catch (_) {}
    cloudCfg = defaultCloudCfg();
    return cloudCfg;
  }

  function saveCloudCfg() {
    if (!cloudCfg) cloudCfg = defaultCloudCfg();
    safeLsSet(LS_CLOUD_KEY, JSON.stringify(cloudCfg));
  }

  function normalizeSupabaseUrl(u) {
    return String(u || "").trim().replace(/\/+$/, "");
  }

  function isCloudReady() {
    return !!(cloudCfg && cloudCfg.enabled && cloudCfg.url && cloudCfg.anonKey && cloudCfg.roomKey && cloudCfg.roomKey.length >= 4);
  }

  function computeRoomFolder(roomKey) {
    const bytes = new TextEncoder().encode("horizon_room::" + String(roomKey || "").trim());
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < bytes.length; i++) {
      h1 ^= bytes[i]; h1 = Math.imul(h1, 0x01000193);
      h2 ^= (bytes[i] ^ (i & 0xff)); h2 = Math.imul(h2, 0x85ebca6b);
    }
    return "rm_" + (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
  }

  function setCloudIndicator(status, title, detail) {
    const dotClass = status === "ok" ? "status-dot dot-saved"
      : status === "syncing" ? "status-dot dot-dirty"
      : status === "err" ? "status-dot dot-err"
      : "status-dot dot-off";
    const d1 = $("cloudDot");
    const d2 = $("cloudModalDot");
    if (d1) d1.className = dotClass;
    if (d2) d2.className = dotClass;
    if (title && $("cloudStatusTitle")) $("cloudStatusTitle").textContent = title;
    if (detail !== undefined && $("cloudStatusText")) $("cloudStatusText").textContent = detail;
  }

  function syncCloudModalFields() {
    if (!cloudCfg) loadCloudCfg();
    if ($("cloudUrlInput")) $("cloudUrlInput").value = cloudCfg.url || "";
    if ($("cloudKeyInput")) $("cloudKeyInput").value = cloudCfg.anonKey || "";
    if ($("cloudRoomInput")) $("cloudRoomInput").value = cloudCfg.roomKey || "";
    if ($("cloudDeviceInput")) $("cloudDeviceInput").value = cloudCfg.deviceName || detectDeviceLabel();
    if ($("chkCloudAuto")) $("chkCloudAuto").checked = !!cloudCfg.autoSync;
    if ($("chkCloudSyncPdf")) $("chkCloudSyncPdf").checked = !!cloudCfg.syncPdf;
    if ($("cloudSqlBox") && !$("cloudSqlBox").value) $("cloudSqlBox").value = SUPABASE_SETUP_SQL;
    if (isCloudReady()) {
      const tStr = cloudCfg.lastSyncAt ? ("Đồng bộ gần nhất: " + new Date(cloudCfg.lastSyncAt).toLocaleTimeString("vi-VN")) : "Đã kết nối sẵn sàng";
      setCloudIndicator("ok", "Đã kết nối phòng: " + cloudCfg.roomKey, tStr + " · Thiết bị: " + (cloudCfg.deviceName || ""));
    } else {
      setCloudIndicator("off", "Chưa kết nối Cloud", "Nhập Project URL, Anon Key, Mã phòng (≥4 ký tự) hoặc dán mã kết nối HZC1 từ máy khác.");
    }
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs || 15000) : null;
    try {
      const opts = Object.assign({}, options || {});
      if (ctrl) opts.signal = ctrl.signal;
      return await fetch(url, opts);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function supabaseRpc(fnName, payload, timeoutMs) {
    if (!isCloudReady()) throw new Error("Chưa cấu hình Supabase Cloud");
    const endpoint = cloudCfg.url + "/rest/v1/rpc/" + fnName;
    const res = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "apikey": cloudCfg.anonKey,
        "Authorization": "Bearer " + cloudCfg.anonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload || {})
    }, timeoutMs || 15000);
    if (!res.ok) {
      let errMsg = "HTTP " + res.status;
      try {
        const j = await res.json();
        if (j && (j.message || j.error_description || j.hint)) {
          errMsg = (j.message || j.error_description) + (j.hint ? (" (" + j.hint + ")") : "");
        }
      } catch (_) {}
      throw new Error(errMsg);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  async function uploadPdfToSupabase(pdfKey, arrayBuf) {
    if (!isCloudReady() || !cloudCfg.syncPdf || !arrayBuf || pdfKey === SCRATCH_PDF_KEY) return null;
    if (arrayBuf.byteLength > CLOUD_MAX_PDF_BYTES) {
      showToast("File PDF lớn hơn 45MB — chỉ đồng bộ lớp màu (bỏ qua tải file PDF lên Storage)", 4200);
      return null;
    }
    const folder = computeRoomFolder(cloudCfg.roomKey);
    const path = folder + "/" + sanitizeFilename(pdfKey) + ".pdf";
    const endpoint = cloudCfg.url + "/storage/v1/object/horizon-pdfs/" + path;
    const res = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        "apikey": cloudCfg.anonKey,
        "Authorization": "Bearer " + cloudCfg.anonKey,
        "Content-Type": "application/pdf",
        "x-upsert": "true"
      },
      body: new Blob([arrayBuf], { type: "application/pdf" })
    }, 45000);
    if (!res.ok) {
      return null;
    }
    return path;
  }

  async function downloadPdfFromSupabase(storagePath) {
    if (!isCloudReady() || !storagePath) return null;
    const endpoint = cloudCfg.url + "/storage/v1/object/horizon-pdfs/" + storagePath;
    const res = await fetchWithTimeout(endpoint, {
      method: "GET",
      headers: {
        "apikey": cloudCfg.anonKey,
        "Authorization": "Bearer " + cloudCfg.anonKey
      }
    }, 45000);
    if (!res.ok) return null;
    return await res.arrayBuffer();
  }

  async function deletePdfFromSupabase(storagePath) {
    if (!isCloudReady() || !storagePath) return;
    try {
      const endpoint = cloudCfg.url + "/storage/v1/object/horizon-pdfs/" + storagePath;
      await fetchWithTimeout(endpoint, {
        method: "DELETE",
        headers: {
          "apikey": cloudCfg.anonKey,
          "Authorization": "Bearer " + cloudCfg.anonKey
        }
      }, 15000);
    } catch (_) {}
  }

  async function cloudDeleteRemoteDoc(pdfKey, storagePath) {
    if (!isCloudReady() || !pdfKey) return;
    await supabaseRpc("horizon_delete_doc", {
      p_room_key: cloudCfg.roomKey,
      p_pdf_key: pdfKey
    });
    if (storagePath) await deletePdfFromSupabase(storagePath);
  }

  function scheduleCloudPush() {
    if (!isCloudReady() || !cloudCfg.autoSync) return;
    clearTimeout(cloudPushTimer);
    setCloudIndicator("syncing", "Đang chờ đẩy lên Cloud...");
    cloudPushTimer = setTimeout(() => {
      cloudPushDoc(state, { silent: true }).catch(() => {});
    }, 1800);
  }

  async function cloudPushDoc(docState, opts) {
    const o = opts || {};
    if (!isCloudReady()) {
      if (!o.silent) showToast("Chưa kết nối Supabase Cloud");
      return false;
    }
    const target = docState || state;
    if (!target || !target.pdfKey) return false;
    const hasContent = hasProjectContent(target);
    if (target.pdfKey === SCRATCH_PDF_KEY && !hasContent) {
      if (!o.silent) showToast("Chưa có dữ liệu bản vẽ, tiến độ hay chấm công để đẩy lên Cloud");
      return false;
    }
    if (cloudBusy && o.silent) return false;
    cloudBusy = true;
    setCloudIndicator("syncing", "Đang đẩy dữ liệu lên Supabase...", target.pdfName || "Lưới CAD mẫu");
    try {
      const map = getSavedDocsMap();
      const existing = map[target.pdfKey] || {};
      let storagePath = target.cloudPdfPath || existing.cloudPdfPath || null;

      // Upload PDF binary once per pdfKey if enabled and not yet uploaded
      if (cloudCfg.syncPdf && target.pdfKey !== SCRATCH_PDF_KEY && !storagePath) {
        const blobRec = await loadPdfBlob(target.pdfKey);
        if (blobRec && blobRec.data) {
          storagePath = await uploadPdfToSupabase(target.pdfKey, blobRec.data);
          if (storagePath) target.cloudPdfPath = storagePath;
        }
      }

      const docCkpts = getCheckpoints().filter((c) => c.pdfKey === target.pdfKey);
      const serverTs = await supabaseRpc("horizon_upsert_doc", {
        p_room_key: cloudCfg.roomKey,
        p_pdf_key: target.pdfKey,
        p_pdf_name: target.pdfName || "",
        p_state_json: target,
        p_checkpoints_json: docCkpts,
        p_pdf_storage_path: storagePath,
        p_updated_by: cloudCfg.deviceName || detectDeviceLabel()
      });

      const tsMs = serverTs ? Date.parse(serverTs) : Date.now();
      const syncedMs = isFinite(tsMs) ? tsMs : Date.now();
      cloudCfg.lastSyncAt = syncedMs;
      saveCloudCfg();

      const freshMap = getSavedDocsMap();
      if (freshMap[target.pdfKey]) {
        freshMap[target.pdfKey].updatedAt = syncedMs;
        freshMap[target.pdfKey].cloudSyncedAt = syncedMs;
        if (storagePath) freshMap[target.pdfKey].cloudPdfPath = storagePath;
        freshMap[target.pdfKey].updatedBy = cloudCfg.deviceName || "";
        if (freshMap[target.pdfKey].state) {
          freshMap[target.pdfKey].state.updatedAt = syncedMs;
          if (storagePath) freshMap[target.pdfKey].state.cloudPdfPath = storagePath;
        }
        safeLsSet(LS_DOCS_KEY, JSON.stringify(freshMap));
      }
      if (target === state) {
        state.updatedAt = syncedMs;
        if (storagePath) state.cloudPdfPath = storagePath;
        saveStateToIdb(state).catch(() => {});
        if (!safeLsSet(LS_STATE_KEY, JSON.stringify(state))) {
          safeLsSet(LS_STATE_KEY, JSON.stringify(stripHeavyPhotosForLsCache(state)));
        }
      }

      setCloudIndicator("ok", "Đã đồng bộ: " + cloudCfg.roomKey, "Đẩy lúc " + new Date(syncedMs).toLocaleTimeString("vi-VN") + " · " + (target.pdfName || "Lưới CAD mẫu"));
      if ($("modalSave") && $("modalSave").classList.contains("is-open")) renderSavedDocs();
      if (!o.silent) showToast("☁️ Đã đẩy bản vẽ lên Supabase Cloud!");
      return true;
    } catch (err) {
      const msg = err && err.message ? err.message : "Lỗi mạng";
      setCloudIndicator("err", "Lỗi đồng bộ Cloud", msg);
      if (!o.silent) showToast("Lỗi đẩy lên Cloud: " + msg, 4500);
      return false;
    } finally {
      cloudBusy = false;
    }
  }

  async function cloudPullAll(opts) {
    const o = opts || {};
    if (!isCloudReady()) {
      if (!o.silent) showToast("Chưa kết nối Supabase Cloud");
      return { ok: false, count: 0 };
    }
    if (cloudBusy && o.silent) return { ok: false, count: 0 };
    cloudBusy = true;
    if (!o.silent) setCloudIndicator("syncing", "Đang kéo dữ liệu từ Supabase...", "Phòng: " + cloudCfg.roomKey);
    try {
      const rows = await supabaseRpc("horizon_list_docs", { p_room_key: cloudCfg.roomKey });
      const list = Array.isArray(rows) ? rows : [];
      const map = getSavedDocsMap();
      let allCkpts = getCheckpoints();
      let updatedCount = 0;
      let currentUpdatedFrom = null;

      for (const row of list) {
        if (!row || !row.pdf_key || !row.state_json) continue;
        const remoteMs = row.updated_at ? Date.parse(row.updated_at) : Date.now();
        const localEntry = map[row.pdf_key];
        const localMs = (localEntry && localEntry.updatedAt) ? localEntry.updatedAt : 0;

        if (o.force || remoteMs > localMs + 1500 || !localEntry) {
          const stObj = Object.assign({}, row.state_json, {
            pdfKey: row.pdf_key,
            pdfName: row.pdf_name || (row.state_json && row.state_json.pdfName) || "",
            cloudPdfPath: row.pdf_storage_path || (row.state_json && row.state_json.cloudPdfPath) || null,
            updatedAt: remoteMs
          });
          map[row.pdf_key] = {
            pdfKey: row.pdf_key,
            pdfName: stObj.pdfName || (row.pdf_key === SCRATCH_PDF_KEY ? "Lưới CAD mẫu" : "Bản PDF"),
            updatedAt: remoteMs,
            regionCount: Array.isArray(stObj.regions) ? stObj.regions.length : 0,
            inkCount: Array.isArray(stObj.inks) ? stObj.inks.length : 0,
            pinCount: Array.isArray(stObj.pins) ? stObj.pins.length : 0,
            cloudPdfPath: stObj.cloudPdfPath,
            cloudSyncedAt: remoteMs,
            updatedBy: row.updated_by || "",
            state: stObj
          };
          // Merge checkpoints for this PDF
          if (Array.isArray(row.checkpoints_json)) {
            allCkpts = allCkpts.filter((c) => c.pdfKey !== row.pdf_key);
            row.checkpoints_json.forEach((ck) => {
              if (ck && ck.payload) allCkpts.push(Object.assign({}, ck, { pdfKey: row.pdf_key }));
            });
          }
          updatedCount++;

          // If this is the currently open PDF and user is idle (not mid-stroke/dirty), live-refresh canvas!
          const canApplyLive = (row.pdf_key === state.pdfKey) && (o.force || (!isDirty && draftPoints.length === 0 && !gestureState));
          if (canApplyLive) {
            const res = normalizeProjectState(stObj);
            state = res.normalized;
            state.updatedAt = remoteMs;
            state.cloudPdfPath = stObj.cloudPdfPath;
            saveStateToIdb(state).catch(() => {});
            if (!safeLsSet(LS_STATE_KEY, JSON.stringify(state))) {
              safeLsSet(LS_STATE_KEY, JSON.stringify(stripHeavyPhotosForLsCache(state)));
            }
            updateDarkBtn();
            updateSpenUiFromState();
            updateLabelBtn();
            updateScaleStrip();
            renderAll();
            currentUpdatedFrom = row.updated_by || "thiết bị khác";
          }
        }
      }

      if (updatedCount > 0) {
        safeLsSet(LS_DOCS_KEY, JSON.stringify(map));
        safeLsSet(LS_CKPT_KEY, JSON.stringify(allCkpts.slice(0, 40)));
      }

      cloudCfg.lastSyncAt = Date.now();
      saveCloudCfg();
      setCloudIndicator("ok", "Đã đồng bộ: " + cloudCfg.roomKey, "Kéo lúc " + new Date(cloudCfg.lastSyncAt).toLocaleTimeString("vi-VN") + " · " + list.length + " bản vẽ trên Cloud");

      if ($("modalSave") && $("modalSave").classList.contains("is-open")) {
        renderSavedDocs();
        renderCheckpoints();
      }

      if (currentUpdatedFrom) {
        showToast("☁️ Đã cập nhật bản vẽ mới nhất từ " + currentUpdatedFrom, 3200);
      } else if (!o.silent) {
        showToast("☁️ Đã kéo xong " + list.length + " bản vẽ từ Cloud (cập nhật " + updatedCount + ")", 3200);
      } else if (o.onBoot && list.length > 0 && state.pdfKey === SCRATCH_PDF_KEY && state.regions.length === 0) {
        showToast("☁️ Có " + list.length + " bản vẽ trên Cloud — mở 💾 Lưu để chọn", 4200);
      }
      return { ok: true, count: list.length, updatedCount };
    } catch (err) {
      const msg = err && err.message ? err.message : "Lỗi kết nối";
      setCloudIndicator("err", "Không kéo được từ Cloud", msg);
      if (!o.silent) showToast("Lỗi kéo từ Cloud: " + msg, 4500);
      return { ok: false, count: 0, error: msg };
    } finally {
      cloudBusy = false;
    }
  }

  function encodeCloudLink(cfg) {
    const c = cfg || cloudCfg || defaultCloudCfg();
    const clean = {
      url: normalizeSupabaseUrl(c.url),
      anonKey: String(c.anonKey || "").trim(),
      roomKey: String(c.roomKey || "").trim(),
      autoSync: !!c.autoSync,
      syncPdf: !!c.syncPdf
    };
    if (!clean.url || !clean.anonKey || clean.roomKey.length < 4) {
      throw new Error("Cần nhập đủ URL, Anon Key và Mã phòng (≥4 ký tự) trước");
    }
    const raw = encodeBase64Utf8(JSON.stringify(clean));
    return "HZC1:" + raw.slice(5);
  }

  function decodeCloudLink(code) {
    const clean = String(code || "").trim();
    if (!clean.startsWith("HZC1:")) throw new Error("Mã kết nối phải bắt đầu bằng HZC1:");
    const jsonStr = decodeBase64Utf8("HZN1:" + clean.slice(5));
    const obj = JSON.parse(jsonStr);
    if (!obj || !obj.url || !obj.anonKey || !obj.roomKey || String(obj.roomKey).trim().length < 4) {
      throw new Error("Mã HZC1 thiếu thông tin kết nối");
    }
    return {
      url: normalizeSupabaseUrl(obj.url),
      anonKey: String(obj.anonKey).trim(),
      roomKey: String(obj.roomKey).trim(),
      autoSync: obj.autoSync !== undefined ? !!obj.autoSync : true,
      syncPdf: obj.syncPdf !== undefined ? !!obj.syncPdf : true
    };
  }

  function startCloudAutoPoll() {
    clearInterval(cloudPollTimer);
    if (!isCloudReady() || !cloudCfg.autoSync) return;
    cloudPollTimer = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine !== false && !isDirty && draftPoints.length === 0 && !gestureState) {
        cloudPullAll({ silent: true }).catch(() => {});
      }
    }, 20000);
  }

  // =========================================================================
  // 11. MODALS, SEARCH, LABEL MODE & BOOT
  // =========================================================================
  function openModal(id) { $(id).classList.add("is-open"); }
  function closeModal(id) { $(id).classList.remove("is-open"); }

  function updateLabelBtn() {
    const map = { off: "Tắt", compact: "Nhỏ", full: "Đủ" };
    $("btnLabelMode").textContent = "🏷️ Nhãn: " + (map[state.labelMode] || "Tắt");
  }

  function updateDarkBtn() {
    document.body.classList.toggle("dark-cad", !!state.darkCad);
    const btn = $("btnDarkToggle");
    if (btn) {
      btn.textContent = state.darkCad ? "☀️" : "🌙";
      btn.classList.toggle("is-active", !!state.darkCad);
    }
  }

  function runPdfSearch(query) {
    const q = String(query || "").trim().toUpperCase();
    if (!q) { searchHits = []; searchIndex = -1; $("searchCount").textContent = "0"; renderUiSvg(); return; }
    if (pdfTextCache.length === 0) {
      showToast("Nạp file PDF để tìm kiếm chữ mã cấu kiện");
      return;
    }
    searchHits = pdfTextCache.filter((t) => t.str.toUpperCase().includes(q));
    searchIndex = searchHits.length > 0 ? 0 : -1;
    $("searchCount").textContent = searchHits.length > 0 ? ("1/" + searchHits.length) : "0";
    if (searchIndex >= 0) focusSearchHit(searchIndex);
    else showToast("Không tìm thấy: " + q);
  }

  function focusSearchHit(idx) {
    const h = searchHits[idx];
    if (!h) return;
    $("searchCount").textContent = (idx + 1) + "/" + searchHits.length;
    const z = Math.max(state.view.zoom, 1.35);
    const r = $("stage").getBoundingClientRect();
    state.view.zoom = z;
    state.view.panX = r.width * 0.5 - h.x * z;
    state.view.panY = r.height * 0.5 - h.y * z;
    applyViewTransform();
  }

  function renderAll() {
    renderColorRow();
    renderOverlaySvg();
    renderUiSvg();
    renderLegend();
    updateSelectionBar();
    updateUndoRedoBtns();
    if (currentTab === "progress") renderProgressView();
    if (currentTab === "labor") renderLaborView();
  }


  // =========================================================================
  // 14C. AUTOCAD DWG / DXF VIEWER ENGINE & 1:1 MM CALIBRATION (v2.0.29)
  // =========================================================================
  let cadDoc = null; // { fileType, entities, bounds, worldW, worldH, scaleToWorld, padWorld, mmPerWorldPx, texts }
  let cadRawSource = null; // { fileType, fileName, mode, masterBlocks, buildEntitiesFn }
  let pendingRebarAfterDraw = false;

  const ACI_COLORS_DARK = {
    1: "#ff4d4f", 2: "#facc15", 3: "#4ade80", 4: "#22d3ee",
    5: "#60a5fa", 6: "#e879f9", 7: "#f1f5f9", 8: "#94a3b8", 9: "#cbd5e1"
  };
  const ACI_COLORS_LIGHT = {
    1: "#dc2626", 2: "#b45309", 3: "#15803d", 4: "#0e7490",
    5: "#1d4ed8", 6: "#a21caf", 7: "#0f172a", 8: "#64748b", 9: "#94a3b8"
  };

  function aciToCss(aci, dark) {
    const n = Math.abs(Math.round(Number(aci) || 7));
    if (n === 7 || n === 256 || n === 0) return dark ? "#e2e8f0" : "#0f172a";
    if (n <= 9) return (dark ? ACI_COLORS_DARK[n] : ACI_COLORS_LIGHT[n]) || (dark ? "#e2e8f0" : "#0f172a");
    if (n >= 250 && n <= 255) {
      const g = Math.round(60 + ((n - 250) / 5) * 165);
      const gv = dark ? g : Math.max(40, 235 - g);
      return "rgb(" + gv + "," + gv + "," + gv + ")";
    }
    // Map AutoCAD ACI 10..249 to crisp HSL hue
    const hue = Math.round(((n - 10) / 240) * 360) % 360;
    const isLightShade = (n % 2) === 1;
    const light = dark ? (isLightShade ? 70 : 58) : (isLightShade ? 44 : 36);
    const sat = (n % 10) >= 6 ? 45 : 78;
    return "hsl(" + hue + "," + sat + "%," + light + "%)";
  }

  function extractCadTextStr(raw) {
    if (raw === null || raw === undefined) return "";
    if (typeof raw === "string") return raw;
    if (typeof raw === "number") return String(raw);
    if (Array.isArray(raw)) return raw.map(extractCadTextStr).filter(Boolean).join(" ");
    if (typeof raw === "object") {
      if (typeof raw.text === "string") return raw.text;
      if (typeof raw.contents === "string") return raw.contents;
      if (typeof raw.value === "string") return raw.value;
      if (typeof raw.string === "string") return raw.string;
      return "";
    }
    return "";
  }

  function cleanCadMtext(raw) {
    const str = extractCadTextStr(raw);
    if (!str || str === "[object Object]") return "";
    return str
      .replace(/\\P/gi, " ")
      .replace(/\{\\[A-Za-z][^;]*;/g, "")
      .replace(/\\[A-Za-z][0-9.,-]*;/g, "")
      .replace(/[{}]/g, "")
      .replace(/%%c/gi, "Ø")
      .replace(/%%d/gi, "°")
      .replace(/%%p/gi, "±")
      .replace(/%%[uo]/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // v2.0.35: Full AutoCAD-grade offline DXF parser (LAYER + BLOCKS + DIMENSION *D + LEADER + INSERT/ATTRIB + Anti-Overlap Master View)
  function parseDxfSource(dxfStr) {
    const lines = String(dxfStr || "").split(/\r?\n/);
    const pairs = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const code = parseInt(lines[i].trim(), 10);
      if (!isNaN(code)) pairs.push({ code, val: lines[i + 1].trim() });
    }

    const layerMap = new Map();
    const blockMap = new Map();
    const modelEnts = [];

    let section = "";
    let i = 0;
    const n = pairs.length;

    const readEntityList = (stopVals, targetArr) => {
      let cur = null;
      let inPoly = false;
      let polyEnt = null;
      let pendingInsert = null;

      const pushCur = () => {
        if (!cur) return;
        const tp = cur.type;
        if (tp === "LINE" && cur.x1 !== undefined && cur.x2 !== undefined) targetArr.push(cur);
        else if ((tp === "LWPOLYLINE" || tp === "LEADER") && cur.pts && cur.pts.length >= 2) targetArr.push(cur);
        else if ((tp === "CIRCLE" || tp === "ARC") && cur.cx !== undefined && cur.r > 0) targetArr.push(cur);
        else if ((tp === "TEXT" || tp === "MTEXT") && cur.text && cur.x !== undefined) targetArr.push(cur);
        else if (tp === "DIMENSION" && (cur.blockName || cur.text)) targetArr.push(cur);
        else if (tp === "SOLID" && cur.pts && cur.pts.length >= 3) targetArr.push(cur);
        else if (tp === "ATTRIB" && cur.text && cur.x !== undefined) {
          if (pendingInsert) pendingInsert.attribs.push(cur);
          else targetArr.push(cur);
        } else if (tp === "INSERT" && cur.name) {
          targetArr.push(cur);
          if (cur.hasAttribs) pendingInsert = cur;
        }
        cur = null;
      };

      while (i < n) {
        const { code, val } = pairs[i];
        if (code === 0 && stopVals.indexOf(val) >= 0) {
          pushCur();
          if (polyEnt && polyEnt.pts.length >= 2) targetArr.push(polyEnt);
          return;
        }
        i++;

        if (code === 0) {
          if (inPoly) {
            if (val === "VERTEX") {
              if (cur && cur.type === "VERTEX") polyEnt.pts.push({ x: cur.x, y: cur.y });
              cur = { type: "VERTEX", x: 0, y: 0 };
              continue;
            } else if (val === "SEQEND") {
              if (cur && cur.type === "VERTEX") polyEnt.pts.push({ x: cur.x, y: cur.y });
              if (polyEnt && polyEnt.pts.length >= 2) targetArr.push(polyEnt);
              polyEnt = null;
              inPoly = false;
              cur = null;
              continue;
            }
          }
          if (pendingInsert && val === "SEQEND") {
            pushCur();
            pendingInsert = null;
            continue;
          }
          pushCur();
          if (val === "POLYLINE") {
            inPoly = true;
            polyEnt = { type: "LWPOLYLINE", pts: [], closed: false, color: 256, layer: "0", paperSpace: false };
            cur = null;
          } else if (val === "ATTDEF") {
            cur = null;
          } else if (val === "LINE" || val === "LWPOLYLINE" || val === "LEADER" || val === "CIRCLE" || val === "ARC" || val === "TEXT" || val === "MTEXT" || val === "ATTRIB") {
            cur = { type: val, color: 256, layer: "0", pts: [], paperSpace: false, rot: 0, flags: 0 };
          } else if (val === "DIMENSION") {
            cur = { type: "DIMENSION", blockName: "", text: "", x: 0, y: 0, color: 256, layer: "0", paperSpace: false };
          } else if (val === "SOLID") {
            cur = { type: "SOLID", pts: [], closed: true, color: 256, layer: "0", paperSpace: false };
          } else if (val === "INSERT") {
            cur = { type: "INSERT", name: "", color: 256, layer: "0", paperSpace: false, x: 0, y: 0, sx: 1, sy: 1, rot: 0, hasAttribs: false, attribs: [] };
          } else {
            cur = null;
          }
          continue;
        }

        if (inPoly && !cur && polyEnt) {
          if (code === 8) polyEnt.layer = val;
          else if (code === 62) polyEnt.color = parseInt(val, 10);
          else if (code === 67) polyEnt.paperSpace = parseInt(val, 10) === 1;
          else if (code === 70) polyEnt.closed = !!(parseInt(val, 10) & 1);
          continue;
        }
        if (inPoly && cur && cur.type === "VERTEX") {
          if (code === 10) cur.x = parseFloat(val) || 0;
          else if (code === 20) cur.y = parseFloat(val) || 0;
          continue;
        }
        if (!cur) continue;

        if (code === 8) cur.layer = val;
        else if (code === 62) cur.color = parseInt(val, 10);
        else if (code === 67) cur.paperSpace = parseInt(val, 10) === 1;
        else if (cur.type === "LINE") {
          if (code === 10) cur.x1 = parseFloat(val) || 0;
          else if (code === 20) cur.y1 = parseFloat(val) || 0;
          else if (code === 11) cur.x2 = parseFloat(val) || 0;
          else if (code === 21) cur.y2 = parseFloat(val) || 0;
        } else if (cur.type === "LWPOLYLINE" || cur.type === "LEADER") {
          if (code === 10) cur.pts.push({ x: parseFloat(val) || 0, y: 0 });
          else if (code === 20 && cur.pts.length) cur.pts[cur.pts.length - 1].y = parseFloat(val) || 0;
          else if (code === 70 && cur.type === "LWPOLYLINE") cur.closed = !!(parseInt(val, 10) & 1);
        } else if (cur.type === "SOLID") {
          if (code === 10 || code === 11 || code === 12 || code === 13) cur.pts.push({ x: parseFloat(val) || 0, y: 0 });
          else if ((code === 20 || code === 21 || code === 22 || code === 23) && cur.pts.length) cur.pts[cur.pts.length - 1].y = parseFloat(val) || 0;
        } else if (cur.type === "CIRCLE" || cur.type === "ARC") {
          if (code === 10) cur.cx = parseFloat(val) || 0;
          else if (code === 20) cur.cy = parseFloat(val) || 0;
          else if (code === 40) cur.r = parseFloat(val) || 0;
          else if (code === 50) cur.a1 = parseFloat(val) || 0;
          else if (code === 51) cur.a2 = parseFloat(val) || 360;
        } else if (cur.type === "TEXT" || cur.type === "MTEXT" || cur.type === "ATTRIB") {
          if (code === 10) cur.x = parseFloat(val) || 0;
          else if (code === 20) cur.y = parseFloat(val) || 0;
          else if (code === 11) cur.ax = parseFloat(val) || 0;
          else if (code === 21) cur.ay = parseFloat(val) || 0;
          else if (code === 40) cur.h = parseFloat(val) || 200;
          else if (code === 50) cur.rot = (parseFloat(val) || 0) * Math.PI / 180;
          else if (code === 70) cur.flags = parseInt(val, 10) || 0;
          else if (code === 72) cur.halign = parseInt(val, 10) || 0;
          else if (code === 73 || code === 74) cur.valign = parseInt(val, 10) || 0;
          else if (code === 1 || code === 3) cur.text = (cur.text || "") + val;
        } else if (cur.type === "DIMENSION") {
          if (code === 2) cur.blockName = val;
          else if (code === 1) cur.text = val;
          else if (code === 11) cur.x = parseFloat(val) || 0;
          else if (code === 21) cur.y = parseFloat(val) || 0;
        } else if (cur.type === "INSERT") {
          if (code === 2) cur.name = val;
          else if (code === 10) cur.x = parseFloat(val) || 0;
          else if (code === 20) cur.y = parseFloat(val) || 0;
          else if (code === 41) cur.sx = parseFloat(val) || 1;
          else if (code === 42) cur.sy = parseFloat(val) || 1;
          else if (code === 50) cur.rot = (parseFloat(val) || 0) * Math.PI / 180;
          else if (code === 66) cur.hasAttribs = parseInt(val, 10) === 1;
        }
      }
      pushCur();
      if (polyEnt && polyEnt.pts.length >= 2) targetArr.push(polyEnt);
    };

    while (i < n) {
      const { code, val } = pairs[i];
      if (code === 0 && val === "SECTION" && i + 1 < n && pairs[i + 1].code === 2) {
        section = pairs[i + 1].val;
        i += 2;
        if (section === "TABLES") {
          let inLayerTbl = false;
          let curLay = null;
          while (i < n) {
            const p = pairs[i++];
            if (p.code === 0 && p.val === "ENDSEC") break;
            if (p.code === 0 && p.val === "TABLE") { inLayerTbl = false; curLay = null; }
            else if (p.code === 2 && !curLay && p.val === "LAYER") { inLayerTbl = true; }
            else if (p.code === 0 && p.val === "ENDTAB") {
              if (curLay && curLay.name) layerMap.set(curLay.name.toLowerCase(), curLay);
              inLayerTbl = false; curLay = null;
            } else if (inLayerTbl && p.code === 0 && p.val === "LAYER") {
              if (curLay && curLay.name) layerMap.set(curLay.name.toLowerCase(), curLay);
              curLay = { name: "", color: 7, visible: true };
            } else if (curLay) {
              if (p.code === 2) curLay.name = p.val;
              else if (p.code === 62) {
                const c = parseInt(p.val, 10);
                if (!isNaN(c)) {
                  if (c < 0) curLay.visible = false;
                  curLay.color = Math.abs(c) || 7;
                }
              } else if (p.code === 70) {
                const fl = parseInt(p.val, 10) || 0;
                if (fl & 1) curLay.visible = false;
              }
            }
          }
          if (curLay && curLay.name) layerMap.set(curLay.name.toLowerCase(), curLay);
        } else if (section === "BLOCKS") {
          while (i < n) {
            const p = pairs[i];
            if (p.code === 0 && p.val === "ENDSEC") { i++; break; }
            if (p.code === 0 && p.val === "BLOCK") {
              i++;
              let bName = "", bx = 0, by = 0;
              while (i < n && pairs[i].code !== 0) {
                if (pairs[i].code === 2) bName = pairs[i].val;
                else if (pairs[i].code === 10) bx = parseFloat(pairs[i].val) || 0;
                else if (pairs[i].code === 20) by = parseFloat(pairs[i].val) || 0;
                i++;
              }
              const bEnts = [];
              readEntityList(["ENDBLK", "ENDSEC"], bEnts);
              if (i < n && pairs[i].code === 0 && pairs[i].val === "ENDBLK") i++;
              if (bName && bEnts.length) {
                blockMap.set(bName, { basePoint: { x: bx, y: by }, entities: bEnts });
              }
            } else {
              i++;
            }
          }
        } else if (section === "ENTITIES") {
          readEntityList(["ENDSEC"], modelEnts);
          if (i < n && pairs[i].code === 0 && pairs[i].val === "ENDSEC") i++;
        }
      } else {
        i++;
      }
    }

    // Detect repeated large master-plan blocks (e.g. XCLIPped sheets of Gc LOP TREN B2 / GIA CUONG LOP DUOI B2)
    const masterBlocks = detectCadMasterBlocks(modelEnts, blockMap, false);

    const buildEntitiesFn = (viewMode) => {
      const out = [];
      const resolveCol = (cRaw, lay, parentCol) => {
        let c = (cRaw === undefined || cRaw === null) ? 256 : Number(cRaw);
        if (c === 0 && parentCol) c = parentCol;
        if (c === 256 || isNaN(c)) {
          const li = layerMap.get(String(lay || "0").toLowerCase());
          c = li ? li.color : 7;
        }
        return Math.abs(c) || 7;
      };

      const filteredTop = filterTopCadEntitiesByView(modelEnts, blockMap, masterBlocks, viewMode, false);

      const flatten = (ents, xf, depth, parentCol) => {
        if (!ents || depth > 5) return;
        const tx = xf ? xf.tx : 0, ty = xf ? xf.ty : 0;
        const bx = xf ? xf.bx : 0, by = xf ? xf.by : 0;
        const sx = xf ? xf.sx : 1, sy = xf ? xf.sy : 1;
        const rot = xf ? xf.rot : 0;
        const cosR = Math.cos(rot), sinR = Math.sin(rot);
        const mapPt = (px, py) => {
          const lx = ((Number(px) || 0) - bx) * sx;
          const ly = ((Number(py) || 0) - by) * sy;
          return { x: tx + lx * cosR - ly * sinR, y: ty + lx * sinR + ly * cosR };
        };
        const scaleAvg = (Math.abs(sx) + Math.abs(sy)) * 0.5 || 1;

        for (let k = 0; k < ents.length; k++) {
          const e = ents[k];
          if (!e || e.paperSpace) continue;
          const lay = String(e.layer || "0");
          const layKey = lay.toLowerCase();
          if (layKey === "defpoints") continue;
          const li = layerMap.get(layKey);
          if (li && !li.visible) continue;
          const col = resolveCol(e.color, lay, parentCol);

          if (e.type === "LINE") {
            const p1 = mapPt(e.x1, e.y1), p2 = mapPt(e.x2, e.y2);
            out.push({ type: "LINE", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color: col, layer: lay });
          } else if (e.type === "LWPOLYLINE" || e.type === "LEADER" || e.type === "SOLID") {
            out.push({ type: "LWPOLYLINE", pts: e.pts.map((pt) => mapPt(pt.x, pt.y)), closed: !!e.closed, color: col, layer: lay });
          } else if (e.type === "CIRCLE") {
            const c = mapPt(e.cx, e.cy);
            out.push({ type: "CIRCLE", cx: c.x, cy: c.y, r: e.r * scaleAvg, color: col, layer: lay });
          } else if (e.type === "ARC") {
            const c = mapPt(e.cx, e.cy);
            const rotDeg = rot * 180 / Math.PI;
            out.push({ type: "ARC", cx: c.x, cy: c.y, r: e.r * scaleAvg, a1: (e.a1 || 0) + rotDeg, a2: (e.a2 || 360) + rotDeg, color: col, layer: lay });
          } else if (e.type === "TEXT" || e.type === "MTEXT" || e.type === "ATTRIB") {
            if (e.type === "ATTRIB" && (e.flags & 1)) continue;
            const clean = cleanCadMtext(e.text);
            if (!clean) continue;
            const ha = e.halign || 0, va = e.valign || 0;
            const useAlign = (ha !== 0 || va !== 0) && e.ax !== undefined && e.ay !== undefined;
            const p = mapPt(useAlign ? e.ax : e.x, useAlign ? e.ay : e.y);
            out.push({ type: e.type === "MTEXT" ? "MTEXT" : "TEXT", x: p.x, y: p.y, h: (e.h || 200) * scaleAvg, rot: rot + (e.rot || 0), halign: ha, valign: va, text: clean, color: col, layer: lay });
          } else if (e.type === "DIMENSION") {
            if (e.blockName && blockMap.has(e.blockName)) {
              const dblk = blockMap.get(e.blockName);
              flatten(dblk.entities, xf, depth + 1, col);
            } else if (e.text && e.text !== "<>") {
              const clean = cleanCadMtext(e.text);
              if (clean) {
                const p = mapPt(e.x, e.y);
                out.push({ type: "TEXT", x: p.x, y: p.y, h: 150 * scaleAvg, rot: rot, text: clean, color: col, layer: lay });
              }
            }
          } else if (e.type === "INSERT" && e.name && blockMap.has(e.name)) {
            if (/^\*paper_space/i.test(e.name)) continue;
            const blk = blockMap.get(e.name);
            const mp = mapPt(e.x, e.y);
            flatten(blk.entities, {
              tx: mp.x, ty: mp.y,
              bx: blk.basePoint.x, by: blk.basePoint.y,
              sx: sx * (e.sx || 1), sy: sy * (e.sy || 1),
              rot: rot + (e.rot || 0)
            }, depth + 1, col);
            if (Array.isArray(e.attribs) && e.attribs.length) {
              e.attribs.forEach((att) => {
                if (!att || (att.flags & 1)) return;
                const attLay = String(att.layer || lay);
                const attLi = layerMap.get(attLay.toLowerCase());
                if (attLi && !attLi.visible) return;
                const clean = cleanCadMtext(att.text);
                if (!clean) return;
                const ha = att.halign || 0, va = att.valign || 0;
                const useAlign = (ha !== 0 || va !== 0) && att.ax !== undefined && att.ay !== undefined;
                const rx = useAlign ? att.ax : att.x;
                const ry = useAlign ? att.ay : att.y;
                const ap = depth === 0 ? { x: rx, y: ry } : mapPt(rx, ry);
                out.push({ type: "TEXT", x: ap.x, y: ap.y, h: (att.h || 200) * (depth === 0 ? 1 : scaleAvg), rot: (depth === 0 ? 0 : rot) + (att.rot || 0), halign: ha, valign: va, text: clean, color: resolveCol(att.color, attLay, col), layer: attLay });
              });
            }
          }
        }
      };

      flatten(filteredTop, null, 0, 7);
      if (!out.length && filteredTop.length) {
        layerMap.forEach((v) => { v.visible = true; });
        flatten(filteredTop, null, 0, 7);
      }
      return out;
    };

    return { masterBlocks, buildEntitiesFn };
  }

  function detectCadMasterBlocks(topEnts, blockMap, isDwg) {
    const counts = new Map();
    (topEnts || []).forEach((e) => {
      if (!e) return;
      const tp = String(e.type || "").toUpperCase();
      if (tp !== "INSERT" || !e.name) return;
      if (e.paperSpace || e.isInPaperSpace) return;
      const nm = String(e.name);
      if (/^\*paper_space|khung\s*ten/i.test(nm)) return;
      const blk = blockMap.get(nm);
      if (!blk || !blk.entities || blk.entities.length < 80) return;
      counts.set(nm, (counts.get(nm) || 0) + 1);
    });
    const masters = [];
    counts.forEach((cnt, name) => {
      const blk = blockMap.get(name);
      masters.push({ name, count: cnt, entCount: blk.entities.length });
    });
    masters.sort((a, b) => b.entCount - a.entCount);
    return masters;
  }

  function filterTopCadEntitiesByView(topEnts, blockMap, masterBlocks, viewMode, isDwg) {
    if (!viewMode || viewMode === "all" || !masterBlocks || !masterBlocks.length) return topEnts;
    const masterSet = new Set(masterBlocks.map((m) => m.name));
    if (viewMode.startsWith("block:")) {
      const target = viewMode.slice(6);
      const matches = (topEnts || []).filter((e) => e && String(e.type || "").toUpperCase() === "INSERT" && String(e.name || "") === target);
      if (!matches.length) return topEnts;
      // Prefer instance closest to origin (0,0) as the clean master plan
      matches.sort((a, b) => {
        const ax = isDwg ? ((a.insertionPoint && a.insertionPoint.x) || 0) : (a.x || 0);
        const ay = isDwg ? ((a.insertionPoint && a.insertionPoint.y) || 0) : (a.y || 0);
        const bx = isDwg ? ((b.insertionPoint && b.insertionPoint.x) || 0) : (b.x || 0);
        const by = isDwg ? ((b.insertionPoint && b.insertionPoint.y) || 0) : (b.y || 0);
        return (Math.abs(ax) + Math.abs(ay)) - (Math.abs(bx) + Math.abs(by));
      });
      const chosen = [matches[0]];
      const tNorm = target.toLowerCase();
      const wantTop = /tren|trên|top/.test(tNorm);
      const wantBot = /duoi|dưới|bot/.test(tNorm);
      (topEnts || []).forEach((e) => {
        if (!e) return;
        const tp = String(e.type || "").toUpperCase();
        if (tp !== "TEXT" && tp !== "MTEXT") return;
        const txt = cleanCadMtext(e.text !== undefined ? e.text : e.contents).toLowerCase();
        if (!txt) return;
        if (wantTop && !(/dưới|duoi|bottom/.test(txt))) chosen.push(e);
        else if (wantBot && !(/trên|tren|top/.test(txt))) chosen.push(e);
        else if (!wantTop && !wantBot) chosen.push(e);
      });
      return chosen;
    }
    // "master": keep 1 clean instance per repeated large block (closest to origin) + all top-level TEXT/MTEXT drawing titles
    const hasDuplicates = masterBlocks.some((m) => m.count >= 2);
    if (!hasDuplicates) return topEnts;
    const bestByMaster = new Map();
    const topTexts = [];
    (topEnts || []).forEach((e) => {
      if (!e) return;
      const tp = String(e.type || "").toUpperCase();
      if (tp === "TEXT" || tp === "MTEXT") { topTexts.push(e); return; }
      if (tp !== "INSERT" || !masterSet.has(String(e.name || ""))) return;
      const nm = String(e.name);
      const ex = isDwg ? ((e.insertionPoint && e.insertionPoint.x) || 0) : (e.x || 0);
      const ey = isDwg ? ((e.insertionPoint && e.insertionPoint.y) || 0) : (e.y || 0);
      const dist = Math.abs(ex) + Math.abs(ey);
      const prev = bestByMaster.get(nm);
      if (!prev || dist < prev.dist) bestByMaster.set(nm, { e, dist });
    });
    const kept = [];
    bestByMaster.forEach((v) => kept.push(v.e));
    topTexts.forEach((t) => kept.push(t));
    return kept.length ? kept : topEnts;
  }

  function buildCadDocFromEntities(entities, fileType) {
    if (!entities || !entities.length) throw new Error("Không tìm thấy đối tượng hình học (LINE/POLYLINE/TEXT) trong bản vẽ CAD");
    const xs = [], ys = [];
    const pushPt = (x, y) => {
      if (isFinite(x) && isFinite(y) && Math.abs(x) < 1e9 && Math.abs(y) < 1e9) {
        xs.push(x); ys.push(y);
      }
    };
    entities.forEach((e) => {
      if (e.type === "LINE") { pushPt(e.x1, e.y1); pushPt(e.x2, e.y2); }
      else if (e.type === "LWPOLYLINE") { (e.pts || []).forEach((p) => pushPt(p.x, p.y)); }
      else if (e.type === "CIRCLE" || e.type === "ARC") { pushPt(e.cx - e.r, e.cy - e.r); pushPt(e.cx + e.r, e.cy + e.r); }
      else if (e.type === "TEXT" || e.type === "MTEXT") { pushPt(e.x, e.y); }
    });
    if (!xs.length) throw new Error("Không xác định được tọa độ bản vẽ CAD");
    xs.sort((a, b) => a - b);
    ys.sort((a, b) => a - b);
    // Use 1%..99% percentile trimming to ignore stray far-away CAD origin dots
    const pLo = Math.floor(xs.length * 0.005);
    const pHi = Math.max(pLo, Math.min(xs.length - 1, Math.floor(xs.length * 0.995)));
    const minX = xs[pLo], maxX = xs[pHi];
    const minY = ys[pLo], maxY = ys[pHi];
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const targetMax = 2200;
    const padWorld = 36;
    const scaleToWorld = (targetMax - padWorld * 2) / Math.max(spanX, spanY);
    const worldW = Math.max(300, Math.round(spanX * scaleToWorld + padWorld * 2));
    const worldH = Math.max(300, Math.round(spanY * scaleToWorld + padWorld * 2));
    const mmPerWorldPx = 1 / scaleToWorld; // AutoCAD drawing units = mm -> exact 1:1 mm calibration

    const toWorld = (x, y) => ({
      x: padWorld + (x - minX) * scaleToWorld,
      y: padWorld + (maxY - y) * scaleToWorld
    });

    const texts = [];
    entities.forEach((e) => {
      if (e.type === "TEXT" || e.type === "MTEXT") {
        const clean = cleanCadMtext(e.text);
        if (!clean) return;
        const wpt = toWorld(e.x, e.y);
        const th = Math.max(6, Math.min(28, (e.h || 180) * scaleToWorld));
        texts.push({ str: clean, x: wpt.x, y: wpt.y, w: clean.length * th * 0.58, h: th });
      }
    });

    return {
      fileType,
      entities,
      bounds: { minX, maxX, minY, maxY, spanX, spanY },
      worldW, worldH, scaleToWorld, padWorld, mmPerWorldPx, toWorld, texts
    };
  }

  function renderCadToCtx(ctx, scaleX, scaleY, offX, offY, dark) {
    if (!cadDoc) return;
    ctx.save();
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    ctx.fillStyle = dark ? "#0b1120" : "#ffffff";
    ctx.fillRect(0, 0, cw, ch);

    const tx = (x) => offX + (cadDoc.padWorld + (x - cadDoc.bounds.minX) * cadDoc.scaleToWorld) * scaleX;
    const ty = (y) => offY + (cadDoc.padWorld + (cadDoc.bounds.maxY - y) * cadDoc.scaleToWorld) * scaleY;
    const sc = cadDoc.scaleToWorld * scaleX;
    const dense = cadDoc.entities.length > 6000;
    // Crisp AutoCAD hairline width so dense rebar layouts never blur into solid dark blocks
    ctx.lineWidth = dense
      ? Math.max(0.28, Math.min(0.85, 0.34 * Math.pow(Math.max(1, scaleX), 0.35)))
      : Math.max(0.45, Math.min(1.1, 0.55 * Math.pow(Math.max(1, scaleX), 0.3)));

    const padCull = 24;
    for (let idx = 0; idx < cadDoc.entities.length; idx++) {
      const e = cadDoc.entities[idx];
      const col = aciToCss(e.color, dark);
      if (e.type === "LINE") {
        const x1 = tx(e.x1), y1 = ty(e.y1), x2 = tx(e.x2), y2 = ty(e.y2);
        if (Math.max(x1, x2) < -padCull || Math.min(x1, x2) > cw + padCull || Math.max(y1, y2) < -padCull || Math.min(y1, y2) > ch + padCull) continue;
        if (Math.abs(x2 - x1) + Math.abs(y2 - y1) < 0.35) continue;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else if (e.type === "LWPOLYLINE" && e.pts && e.pts.length >= 2) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let k = 0; k < e.pts.length; k++) {
          const px = tx(e.pts[k].x), py = ty(e.pts[k].y);
          if (px < minX) minX = px; if (px > maxX) maxX = px;
          if (py < minY) minY = py; if (py > maxY) maxY = py;
        }
        if (maxX < -padCull || minX > cw + padCull || maxY < -padCull || minY > ch + padCull) continue;
        if ((maxX - minX) + (maxY - minY) < 0.35) continue;
        ctx.strokeStyle = col;
        ctx.beginPath();
        for (let k = 0; k < e.pts.length; k++) {
          const px = tx(e.pts[k].x), py = ty(e.pts[k].y);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        if (e.closed) ctx.closePath();
        ctx.stroke();
      } else if (e.type === "CIRCLE") {
        const rPx = e.r * sc;
        if (rPx < 0.4) continue;
        const cx = tx(e.cx), cy = ty(e.cy);
        if (cx + rPx < -padCull || cx - rPx > cw + padCull || cy + rPx < -padCull || cy - rPx > ch + padCull) continue;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
        ctx.stroke();
      } else if (e.type === "ARC") {
        const rPx = e.r * sc;
        if (rPx < 0.4) continue;
        const cx = tx(e.cx), cy = ty(e.cy);
        if (cx + rPx < -padCull || cx - rPx > cw + padCull || cy + rPx < -padCull || cy - rPx > ch + padCull) continue;
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.arc(cx, cy, rPx, -(e.a2 || 360) * Math.PI / 180, -(e.a1 || 0) * Math.PI / 180);
        ctx.stroke();
      } else if (e.type === "TEXT" || e.type === "MTEXT") {
        const rawFs = (e.h || 180) * sc;
        if (rawFs < 3.2) continue; // Hide microscopic text when zoomed out so labels stay clean
        const txt = cleanCadMtext(e.text);
        if (!txt) continue;
        const px = tx(e.x), py = ty(e.y);
        if (px < -180 || px > cw + 180 || py < -40 || py > ch + 40) continue;
        const fs = Math.min(72, rawFs);
        ctx.fillStyle = col;
        ctx.font = fs.toFixed(1) + "px sans-serif";
        const ha = e.halign || 0, va = e.valign || 0;
        ctx.textAlign = (ha === 1 || ha === 4) ? "center" : (ha === 2 ? "right" : "left");
        ctx.textBaseline = (ha === 4 || va === 2) ? "middle" : (va === 3 ? "top" : "alphabetic");
        if (e.rot && Math.abs(e.rot) > 0.02) {
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(-e.rot);
          ctx.fillText(txt, 0, 0);
          ctx.restore();
        } else {
          ctx.fillText(txt, px, py);
        }
      }
    }
    ctx.restore();
  }

  function renderCadBase() {
    if (!cadDoc) return;
    state.worldW = cadDoc.worldW;
    state.worldH = cadDoc.worldH;
    baseCanvasScale = Math.min(1.5, MAX_BASE_CANVAS_DIM / Math.max(cadDoc.worldW, cadDoc.worldH));
    const c = $("pdfBaseCanvas");
    c.width = Math.round(cadDoc.worldW * baseCanvasScale);
    c.height = Math.round(cadDoc.worldH * baseCanvasScale);
    c.style.width = cadDoc.worldW + "px";
    c.style.height = cadDoc.worldH + "px";
    const ctx = c.getContext("2d", { alpha: false });
    renderCadToCtx(ctx, baseCanvasScale, baseCanvasScale, 0, 0, !!state.darkCad);
    $("emptyBanner").classList.remove("is-open");
    scheduleHiResRender();
  }

  function renderCadHiResTile() {
    if (!cadDoc) return;
    const hr = $("pdfHiResCanvas");
    const stageRect = $("stage").getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const snapZoom = state.view.zoom;
    const effectiveScale = snapZoom * dpr;
    if (effectiveScale <= baseCanvasScale * 1.15 || stageRect.width < 10 || stageRect.height < 10) {
      hr.style.display = "none";
      return;
    }
    const w = Math.max(1, Math.round(stageRect.width * dpr));
    const h = Math.max(1, Math.round(stageRect.height * dpr));
    hr.width = w;
    hr.height = h;
    hr.style.display = "block";
    hr.style.position = "absolute";
    hr.style.left = (-state.view.panX / snapZoom) + "px";
    hr.style.top = (-state.view.panY / snapZoom) + "px";
    hr.style.width = (stageRect.width / snapZoom) + "px";
    hr.style.height = (stageRect.height / snapZoom) + "px";
    const ctx = hr.getContext("2d", { alpha: false });
    renderCadToCtx(ctx, effectiveScale, effectiveScale, state.view.panX * dpr, state.view.panY * dpr, !!state.darkCad);
  }

  let cachedLibreDwg = null;
  let cachedDwgFileType = { DWG: 0 };

  async function resolveVerifiedWasmDir(pkgBase) {
    const relPaths = [
      "/wasm/libredwg-web.wasm",
      "/dist/libredwg-web.wasm",
      "/wasm/libredwg.wasm",
      "/dist/libredwg.wasm"
    ];
    let lastErr = "";
    for (const rel of relPaths) {
      const url = pkgBase + rel;
      try {
        const res = await fetch(url, { mode: "cors", cache: "force-cache" });
        if (!res.ok) { lastErr = "HTTP " + res.status; continue; }
        const buf = await res.arrayBuffer();
        const head = new Uint8Array(buf.slice(0, 4));
        if (head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d) {
          return { wasmUrl: url, dirNoSlash: url.replace(/\/[^/]+$/, "") };
        }
        lastErr = "Không phải WASM hợp lệ";
      } catch (e) {
        lastErr = (e && e.message) ? e.message : "Lỗi mạng";
      }
    }
    throw new Error("Không tải được file WASM từ CDN (" + lastErr + ")");
  }

  async function getLibreDwgInstance() {
    if (cachedLibreDwg) return { lib: cachedLibreDwg, Dwg_File_Type: cachedDwgFileType };
    const pkgBase = "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web";
    const { wasmUrl, dirNoSlash } = await resolveVerifiedWasmDir(pkgBase);
    const dirWithSlash = dirNoSlash + "/";

    const modUrls = [
      pkgBase + "/dist/libredwg-web.js",
      "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web/+esm"
    ];
    let mod = null;
    let modErr = "";
    for (const mu of modUrls) {
      try {
        mod = await import(mu);
        if (mod && (mod.LibreDwg || (mod.default && mod.default.LibreDwg))) break;
      } catch (e) {
        modErr = (e && e.message) ? e.message : String(e);
      }
    }
    const LibreDwg = mod && (mod.LibreDwg || (mod.default && mod.default.LibreDwg));
    const Dwg_File_Type = (mod && (mod.Dwg_File_Type || (mod.default && mod.default.Dwg_File_Type))) || { DWG: 0 };
    if (!LibreDwg) throw new Error("Không nạp được module LibreDwg (" + (modErr || "lỗi import ESM") + ")");

    const createArgs = [dirNoSlash, dirWithSlash, wasmUrl, undefined];
    let lib = null;
    let createErr = "";
    for (const arg of createArgs) {
      try {
        lib = arg === undefined ? await LibreDwg.create() : await LibreDwg.create(arg);
        if (lib && typeof lib.dwg_read_data === "function") break;
      } catch (e) {
        createErr = (e && e.message) ? e.message : String(e);
      }
    }
    if (!lib) throw new Error("Khởi tạo WASM thất bại: " + createErr);
    cachedLibreDwg = lib;
    cachedDwgFileType = Dwg_File_Type;
    return { lib, Dwg_File_Type };
  }

  function resolveCadColor(entColor, layerName, layerMap, parentColor) {
    let c = (entColor === undefined || entColor === null) ? 256 : Number(entColor);
    if (c === 0 && parentColor) c = parentColor;
    if (c === 256 || isNaN(c)) {
      const linfo = layerMap && layerMap.get(String(layerName || "0").toLowerCase());
      c = linfo ? linfo.color : 7;
    }
    return Math.abs(c) || 7;
  }

  function extractDwgEntitiesRecursive(rawEnts, blockMap, layerMap, out, xf, depth, parentColor) {
    if (!Array.isArray(rawEnts) || depth > 5) return;
    const tx = xf ? xf.tx : 0;
    const ty = xf ? xf.ty : 0;
    const bx = xf ? (xf.bx || 0) : 0;
    const by = xf ? (xf.by || 0) : 0;
    const sx = xf ? xf.sx : 1;
    const sy = xf ? xf.sy : 1;
    const rot = xf ? xf.rot : 0;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const mapPt = (px, py) => {
      const lx = ((Number(px) || 0) - bx) * sx;
      const ly = ((Number(py) || 0) - by) * sy;
      return {
        x: tx + lx * cosR - ly * sinR,
        y: ty + lx * sinR + ly * cosR
      };
    };
    const scaleAvg = (Math.abs(sx) + Math.abs(sy)) * 0.5 || 1;

    for (let i = 0; i < rawEnts.length; i++) {
      const e = rawEnts[i];
      if (!e || !e.type) continue;
      if (e.paperSpace || e.isInPaperSpace || e.isVisible === false) continue;

      const lay = String(e.layer || "0");
      const layKey = lay.toLowerCase();
      if (layKey === "defpoints") continue;
      const linfo = layerMap && layerMap.get(layKey);
      if (linfo && !linfo.visible) continue;

      const tp = String(e.type).toUpperCase();
      const col = resolveCadColor(e.colorIndex, lay, layerMap, parentColor);

      if (tp === "LINE" && e.startPoint && e.endPoint) {
        const p1 = mapPt(e.startPoint.x, e.startPoint.y);
        const p2 = mapPt(e.endPoint.x, e.endPoint.y);
        out.push({ type: "LINE", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color: col, layer: lay });
      } else if ((tp === "LWPOLYLINE" || tp === "POLYLINE" || tp === "2DPOLYLINE" || tp === "3DPOLYLINE") && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        out.push({
          type: "LWPOLYLINE",
          pts: e.vertices.map((v) => mapPt(v.x, v.y)),
          closed: !!(e.flag & 1 || e.closed),
          color: col, layer: lay
        });
      } else if (tp === "CIRCLE" && e.center && e.radius > 0) {
        const c = mapPt(e.center.x, e.center.y);
        out.push({ type: "CIRCLE", cx: c.x, cy: c.y, r: e.radius * scaleAvg, color: col, layer: lay });
      } else if (tp === "ARC" && e.center && e.radius > 0) {
        const c = mapPt(e.center.x, e.center.y);
        const rotDeg = rot * 180 / Math.PI;
        out.push({
          type: "ARC", cx: c.x, cy: c.y, r: e.radius * scaleAvg,
          a1: (e.startAngle || 0) * 180 / Math.PI + rotDeg,
          a2: (e.endAngle || Math.PI * 2) * 180 / Math.PI + rotDeg,
          color: col, layer: lay
        });
      } else if (tp === "ATTDEF") {
        // AutoCAD ATTDEF inside blocks are template placeholders (e.g., Ø1 / 10a200 / 555a333) — never draw!
        continue;
      } else if (tp === "TEXT" || tp === "MTEXT" || tp === "ATTRIB") {
        if (tp === "ATTRIB" && ((typeof e.flags === "number" && (e.flags & 1)) || e.invisible)) continue;
        const rawTxt = cleanCadMtext(e.text !== undefined ? e.text : e.contents);
        if (!rawTxt) continue;
        const ha = Number(e.halign !== undefined ? e.halign : (e.horizontalAlignment || 0)) || 0;
        const va = Number(e.valign !== undefined ? e.valign : (e.verticalAlignment || 0)) || 0;
        const endPt = e.endPoint || e.alignmentPoint || e.secondAlignmentPoint;
        const startPt = e.startPoint || e.insertionPoint || e.position;
        const ptRaw = ((ha !== 0 || va !== 0) && endPt && (isFinite(endPt.x) && isFinite(endPt.y))) ? endPt : (startPt || endPt || { x: 0, y: 0 });
        const p = mapPt(ptRaw.x, ptRaw.y);
        const hRaw = Number(e.textHeight || e.height || e.capHeight || (e.text && e.text.height)) || 220;
        const tRot = rot + (Number(e.rotation) || 0);
        out.push({ type: tp === "MTEXT" ? "MTEXT" : "TEXT", x: p.x, y: p.y, h: hRaw * scaleAvg, rot: tRot, halign: ha, valign: va, text: rawTxt, color: col, layer: lay });
      } else if (tp === "LEADER" && Array.isArray(e.vertices) && e.vertices.length >= 2) {
        out.push({
          type: "LWPOLYLINE",
          pts: e.vertices.map((v) => mapPt(v.x, v.y)),
          closed: false, color: col, layer: lay
        });
      } else if (tp === "SOLID" && e.corner1 && e.corner2 && e.corner3) {
        const pts = [mapPt(e.corner1.x, e.corner1.y), mapPt(e.corner2.x, e.corner2.y), mapPt(e.corner3.x, e.corner3.y)];
        if (e.corner4) pts.push(mapPt(e.corner4.x, e.corner4.y));
        out.push({ type: "LWPOLYLINE", pts, closed: true, color: col, layer: lay });
      } else if (tp === "DIMENSION") {
        const dimBlkName = e.name || e.blockName || "";
        if (dimBlkName && blockMap && blockMap.has(dimBlkName)) {
          const dblk = blockMap.get(dimBlkName);
          extractDwgEntitiesRecursive(dblk.entities, blockMap, layerMap, out, xf, depth + 1, col);
        } else {
          const dimTxt = cleanCadMtext(e.text);
          if (dimTxt && dimTxt !== "<>") {
            const ptRaw = e.textPoint || e.definitionPoint || { x: 0, y: 0 };
            const p = mapPt(ptRaw.x, ptRaw.y);
            out.push({ type: "TEXT", x: p.x, y: p.y, h: 150 * scaleAvg, text: dimTxt, color: col, layer: lay });
          }
        }
      } else if (tp === "INSERT" && e.name && blockMap && blockMap.has(e.name)) {
        const bname = String(e.name);
        if (/^\*paper_space/i.test(bname)) continue;
        const blk = blockMap.get(bname);
        const insPt = e.insertionPoint || { x: 0, y: 0 };
        const mp = mapPt(insPt.x, insPt.y);
        const childXf = {
          tx: mp.x, ty: mp.y,
          bx: blk.basePoint ? (Number(blk.basePoint.x) || 0) : 0,
          by: blk.basePoint ? (Number(blk.basePoint.y) || 0) : 0,
          sx: sx * (e.xScale || 1),
          sy: sy * (e.yScale || 1),
          rot: rot + (e.rotation || 0)
        };
        extractDwgEntitiesRecursive(blk.entities, blockMap, layerMap, out, childXf, depth + 1, col);
        // Render real visible ATTRIB values attached to this INSERT (already in parent/world space)
        if (Array.isArray(e.attribs) && e.attribs.length) {
          for (let ai = 0; ai < e.attribs.length; ai++) {
            const att = e.attribs[ai];
            if (!att || att.invisible || (typeof att.flags === "number" && (att.flags & 1))) continue;
            const attLay = String(att.layer || lay);
            const attLinfo = layerMap && layerMap.get(attLay.toLowerCase());
            if (attLinfo && !attLinfo.visible) continue;
            const attTxt = cleanCadMtext(att.text !== undefined ? att.text : att.contents);
            if (!attTxt) continue;
            const ha = Number(att.halign !== undefined ? att.halign : (att.horizontalAlignment || 0)) || 0;
            const va = Number(att.valign !== undefined ? att.valign : (att.verticalAlignment || 0)) || 0;
            const endPt = att.endPoint || att.alignmentPoint || att.secondAlignmentPoint;
            const startPt = att.startPoint || att.insertionPoint || att.position;
            const aptRaw = ((ha !== 0 || va !== 0) && endPt && (isFinite(endPt.x) && isFinite(endPt.y))) ? endPt : (startPt || endPt || insPt);
            const ap = depth === 0 ? { x: Number(aptRaw.x) || 0, y: Number(aptRaw.y) || 0 } : mapPt(aptRaw.x, aptRaw.y);
            const ah = Number(att.textHeight || att.height || att.capHeight || (att.text && att.text.height)) || 220;
            const acol = resolveCadColor(att.colorIndex, attLay, layerMap, col);
            out.push({ type: "TEXT", x: ap.x, y: ap.y, h: ah * (depth === 0 ? 1 : scaleAvg), rot: (depth === 0 ? 0 : rot) + (Number(att.rotation) || 0), halign: ha, valign: va, text: attTxt, color: acol, layer: attLay });
          }
        }
      }
    }
  }

  async function parseDwgViaWasm(arrayBuf) {
    const header = new TextDecoder("ascii").decode(new Uint8Array(arrayBuf.slice(0, 6)));
    const verMap = {
      AC1015: "AutoCAD 2000", AC1018: "AutoCAD 2004", AC1021: "AutoCAD 2007",
      AC1024: "AutoCAD 2010", AC1027: "AutoCAD 2013", AC1032: "AutoCAD 2018+"
    };
    const verLabel = verMap[header] || header || "DWG";
    try {
      showToast("⏳ Đang tải bộ giải mã DWG (" + verLabel + ")...", 3500);
      const { lib, Dwg_File_Type } = await getLibreDwgInstance();
      const dwg = lib.dwg_read_data(new Uint8Array(arrayBuf), Dwg_File_Type.DWG);
      const db = lib.convert(dwg);
      if (lib.dwg_free) lib.dwg_free(dwg);

      // Build AutoCAD Layer visibility & ByLayer color table
      const layerMap = new Map();
      const layerEntries = db && db.tables && db.tables.LAYER && Array.isArray(db.tables.LAYER.entries)
        ? db.tables.LAYER.entries : [];
      layerEntries.forEach((l) => {
        if (!l || !l.name) return;
        const cRaw = (l.colorIndex !== undefined ? l.colorIndex : l.color);
        const isOff = !!(l.off || l.frozen || (typeof cRaw === "number" && cRaw < 0) || (typeof l.flag === "number" && (l.flag & 1)));
        layerMap.set(String(l.name).toLowerCase(), {
          color: Math.abs(Number(cRaw) || 7) || 7,
          visible: !isOff
        });
      });

      const blockMap = new Map();
      const blockRecs = db && db.tables && db.tables.BLOCK_RECORD && Array.isArray(db.tables.BLOCK_RECORD.entries)
        ? db.tables.BLOCK_RECORD.entries : [];
      blockRecs.forEach((b) => {
        if (b && b.name && Array.isArray(b.entities) && b.entities.length) {
          blockMap.set(b.name, { entities: b.entities, basePoint: b.basePoint || { x: 0, y: 0 } });
        }
      });

      const rawEnts = (db && Array.isArray(db.entities)) ? db.entities : [];
      const masterBlocks = detectCadMasterBlocks(rawEnts, blockMap, true);
      const buildEntitiesFn = (viewMode) => {
        const filteredTop = filterTopCadEntitiesByView(rawEnts, blockMap, masterBlocks, viewMode, true);
        const out = [];
        extractDwgEntitiesRecursive(filteredTop, blockMap, layerMap, out, null, 0, 7);
        if (!out.length && filteredTop.length) {
          layerMap.forEach((v) => { v.visible = true; });
          extractDwgEntitiesRecursive(filteredTop, blockMap, layerMap, out, null, 0, 7);
        }
        return out;
      };
      return { masterBlocks, buildEntitiesFn };
    } catch (err) {
      throw new Error("Không giải mã trực tiếp được file DWG (" + verLabel + ") trên trình duyệt (" + (err && err.message ? err.message : "cần mạng tải WASM") + "). Mẹo nhanh 3 giây: mở trong AutoCAD → Save As → chọn AutoCAD 2013 DXF (.dxf) rồi nạp lại — mở tức thì 100% offline & chuẩn tỉ lệ 1:1 mm!");
    }
  }

  function updateCadBlockSelectorUi() {
    const sel = $("cadBlockSelect");
    if (!sel) return;
    if (!cadRawSource || !cadRawSource.masterBlocks || !cadRawSource.masterBlocks.length) {
      sel.style.display = "none";
      sel.innerHTML = "";
      return;
    }
    const opts = [];
    const hasDup = cadRawSource.masterBlocks.some((m) => m.count >= 2);
    if (hasDup || cadRawSource.masterBlocks.length >= 2) {
      opts.push('<option value="master">📐 Mặt bằng gốc (không chồng)</option>');
    }
    cadRawSource.masterBlocks.forEach((m) => {
      opts.push('<option value="block:' + escapeHtml(m.name) + '">🔹 Chỉ: ' + escapeHtml(m.name) + '</option>');
    });
    opts.push('<option value="all">🗂️ Tất cả Block (toàn file)</option>');
    sel.innerHTML = opts.join("");
    sel.value = cadRawSource.mode || "master";
    sel.style.display = "inline-block";
  }

  function applyCadViewMode(viewMode) {
    if (!cadRawSource) return;
    cadRawSource.mode = viewMode || "master";
    const entities = cadRawSource.buildEntitiesFn(cadRawSource.mode);
    const parsed = buildCadDocFromEntities(entities, cadRawSource.fileType);
    cadDoc = parsed;
    pdfTextCache = parsed.texts.slice();
    state.mmPerWorldPx = parsed.mmPerWorldPx;
    state.scaleSource = "CAD " + cadRawSource.fileType.toUpperCase() + " 1:1 mm";
    renderCadBase();
    updateScaleStrip();
    zoomFit();
    renderAll();
    const label = cadRawSource.mode.startsWith("block:") ? cadRawSource.mode.slice(6) : (cadRawSource.mode === "master" ? "Mặt bằng gốc (không chồng)" : "Toàn file CAD");
    showToast("📐 Đã chuyển khung CAD: " + label + " (" + parsed.entities.length + " nét, " + parsed.texts.length + " chữ)", 3500);
  }

  async function loadCadBufferInternal(arrayBuf, fileName, fileType, opts) {
    const o = opts || {};
    let src = null;
    if (fileType === "dxf") {
      const txt = new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(arrayBuf));
      src = parseDxfSource(txt);
    } else {
      src = await parseDwgViaWasm(arrayBuf);
    }
    const defaultMode = (src.masterBlocks && src.masterBlocks.some((m) => m.count >= 2)) ? "master" : "all";
    cadRawSource = { fileType, fileName, mode: defaultMode, masterBlocks: src.masterBlocks || [], buildEntitiesFn: src.buildEntitiesFn };
    const entities = cadRawSource.buildEntitiesFn(defaultMode);
    const parsed = buildCadDocFromEntities(entities, fileType);
    cadDoc = parsed;
    pdfDoc = null;
    pdfPage = null;
    pdfArrayBuffer = arrayBuf.slice(0);
    pdfTextCache = parsed.texts.slice();

    const newKey = computePdfKey(arrayBuf, fileName);
    const savedDocs = getSavedDocsMap();
    if (state.pdfKey !== newKey) {
      if (savedDocs[newKey] && savedDocs[newKey].state) {
        const res = normalizeProjectState(savedDocs[newKey].state);
        state = res.normalized;
        state.pdfKey = newKey;
      } else {
        state = createFreshPdfState(newKey, fileName);
      }
    }
    state.pdfName = fileName;
    state.mmPerWorldPx = parsed.mmPerWorldPx;
    state.scaleSource = "CAD " + fileType.toUpperCase() + " 1:1 mm";
    if (!o.skipSaveBlob) {
      await savePdfBlob(arrayBuf.slice(0), fileName, newKey);
    }
    $("pdfNameChip").textContent = fileName;
    $("pdfNameChip").title = fileName;
    $("btnPdfText").textContent = "Đổi file";
    updateCadBlockSelectorUi();
    renderCadBase();
    updateDarkBtn();
    updateScaleStrip();
    zoomFit();
    renderAll();
    persistStateNow({ pushCloudNow: false });
    const extraNote = (defaultMode === "master" && cadRawSource.masterBlocks.length)
      ? (" · Đã lọc chống chồng (" + cadRawSource.masterBlocks.length + " mặt bằng gốc — đổi ở góc trên phải)")
      : "";
    showToast("✅ Đã nạp bản vẽ " + fileType.toUpperCase() + " (" + parsed.entities.length + " nét CAD, " + parsed.texts.length + " chữ · 1:1 mm)" + extraNote, 5000);
  }

  // =========================================================================
  // 14D. ZONE-BASED REBAR TAKEOFF ON DRAWING (v2.0.29)
  // =========================================================================
  let rbActiveRegId = "";
  let rbWorkingItems = [];

  function steelUnitWeightKgPerM(dMm) {
    const d = Math.max(4, Number(dMm) || 12);
    return 0.006165 * d * d;
  }

  function getRegionGeoMeters(reg) {
    if (!reg || !Array.isArray(reg.points) || reg.points.length < 3) {
      return { areaM2: 0, perimM: 0, lxM: 0, lyM: 0, bb: { x: 0, y: 0, w: 0, h: 0 } };
    }
    const bb = polyBbox(reg.points);
    return {
      areaM2: worldAreaToM2(polyAreaWorld(reg.points)),
      perimM: worldLenToM(polyPerimeterWorld(reg.points)),
      lxM: worldLenToM(bb.w),
      lyM: worldLenToM(bb.h),
      bb
    };
  }

  function scanRebarCalloutsInRegion(reg) {
    const found = [];
    if (!reg || !Array.isArray(reg.points) || reg.points.length < 3 || !Array.isArray(pdfTextCache) || !pdfTextCache.length) return found;
    const bb = polyBbox(reg.points);
    const pad = 28;
    const seen = new Set();
    const reMesh = /(?:Ø|ø|Φ|φ|%%c|phi|[dD])\s*(\d{1,2})\s*(?:a|@|-|\/)\s*(\d{2,3})/i;
    const reBar = /(\d{1,3})\s*(?:Ø|ø|Φ|φ|%%c|phi|[dD])\s*(\d{1,2})(?:[^\d]*(?:L|l)\s*=\s*(\d{3,5}))?/i;

    for (const t of pdfTextCache) {
      const s = String(t.str || "").trim();
      if (!s || s.length > 48) continue;
      if (t.x < bb.x - pad || t.x > bb.x + bb.w + pad || t.y < bb.y - pad || t.y > bb.y + bb.h + pad) continue;
      const mMesh = s.match(reMesh);
      if (mMesh) {
        const d = parseInt(mMesh[1], 10);
        const sp = parseInt(mMesh[2], 10);
        if (d >= 6 && d <= 36 && sp >= 50 && sp <= 500) {
          const k = "mesh_" + d + "_" + sp;
          if (!seen.has(k)) {
            seen.add(k);
            found.push({ mode: "mesh", raw: s, label: "Ø" + d + "a" + sp, d, spacing: sp });
          }
          continue;
        }
      }
      const mBar = s.match(reBar);
      if (mBar) {
        const cnt = parseInt(mBar[1], 10);
        const d = parseInt(mBar[2], 10);
        const lenMm = mBar[3] ? parseInt(mBar[3], 10) : 0;
        if (cnt >= 1 && cnt <= 500 && d >= 6 && d <= 36) {
          const k = "bar_" + cnt + "_" + d + "_" + lenMm;
          if (!seen.has(k)) {
            seen.add(k);
            found.push({ mode: "bar", raw: s, label: cnt + "Ø" + d + (lenMm ? (" L=" + (lenMm / 1000).toFixed(2) + "m") : ""), count: cnt, d, cutLenM: lenMm ? Number((lenMm / 1000).toFixed(2)) : 0 });
          }
        }
      }
    }
    return found;
  }

  function calcRebarRow(item, geo, wastePct) {
    const d = Math.max(6, Math.min(40, Number(item.d) || 12));
    const wp = Math.max(0, Number(wastePct) || 0);
    const factor = 1 + wp / 100;
    const unitW = steelUnitWeightKgPerM(d);
    let barsCount = 0;
    let netLenM = 0;
    const segments = [];

    if (item.mode === "bar") {
      barsCount = Math.max(0, Math.round(Number(item.count) || 0));
      const cutL = Math.max(0, Number(item.cutLenM) || 0);
      netLenM = barsCount * cutL;
      if (barsCount > 0 && cutL > 0.05) {
        segments.push({ d, lenM: cutL, count: barsCount, label: item.name || ("Thanh Ø" + d) });
      }
    } else {
      const spM = Math.max(0.05, (Number(item.spacing) || 150) / 1000);
      const layers = Math.max(1, Math.round(Number(item.layers) || 1));
      const lx = Math.max(0, geo.lxM || 0);
      const ly = Math.max(0, geo.lyM || 0);
      // Scale bounding-box bar estimate by actual polygon fill ratio so L-shaped or irregular zones are accurate!
      const boxArea = lx * ly;
      const fillRatio = (boxArea > 0.01 && geo.areaM2 > 0) ? Math.min(1, geo.areaM2 / boxArea) : 1;
      const dir = item.dir || "xy";
      let len1Layer = 0;
      let cnt1Layer = 0;
      if (dir === "x" || dir === "xy") {
        const nx = ly > 0 ? (Math.ceil(ly / spM) + 1) : 0;
        const cutLx = Math.max(0, lx * fillRatio);
        cnt1Layer += nx;
        len1Layer += nx * cutLx;
        if (nx > 0 && cutLx > 0.05) {
          segments.push({ d, lenM: cutLx, count: nx * layers, label: (item.name || ("Lưới Ø" + d)) + " (X)" });
        }
      }
      if (dir === "y" || dir === "xy") {
        const ny = lx > 0 ? (Math.ceil(lx / spM) + 1) : 0;
        const cutLy = Math.max(0, ly * fillRatio);
        cnt1Layer += ny;
        len1Layer += ny * cutLy;
        if (ny > 0 && cutLy > 0.05) {
          segments.push({ d, lenM: cutLy, count: ny * layers, label: (item.name || ("Lưới Ø" + d)) + " (Y)" });
        }
      }
      barsCount = Math.round(cnt1Layer * layers);
      netLenM = len1Layer * layers;
    }

    const totalLenM = netLenM * factor;
    const netWeightKg = netLenM * unitW;
    const weightKg = totalLenM * unitW;
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    const bars117 = totalLenM > 0 ? Math.ceil(totalLenM / stockL) : 0;
    return { d, barsCount, netLenM, totalLenM, netWeightKg, weightKg, bars117, segments };
  }

  // v2.0.30: 1D Cutting Stock Optimizer (First-Fit Decreasing) grouped by diameter
  function computeRebarCuttingPlan(items, geo, stockLenM, lapFactorD) {
    const stockL = Math.max(3, Math.min(15, Number(stockLenM) || 11.7));
    const lapMult = Math.max(20, Math.min(60, Number(lapFactorD) || 40));
    const byDiamSegs = {};

    (items || []).forEach((it) => {
      const c = calcRebarRow(it, geo, 0);
      c.segments.forEach((seg) => {
        if (!byDiamSegs[seg.d]) byDiamSegs[seg.d] = [];
        byDiamSegs[seg.d].push(seg);
      });
    });

    const groups = [];
    let grandStockBars = 0;
    let grandNetKg = 0;
    let grandStockKg = 0;
    let grandReuseM = 0;
    let grandScrapM = 0;
    let grandSplices = 0;

    Object.keys(byDiamSegs).sort((a, b) => Number(a) - Number(b)).forEach((dk) => {
      const d = Number(dk);
      const unitW = steelUnitWeightKgPerM(d);
      const lapM = Math.min(stockL * 0.4, (lapMult * d) / 1000);
      const pieces = [];
      let fullBarsFromLong = 0;
      let splices = 0;
      let netRequiredLenM = 0;

      byDiamSegs[dk].forEach((seg) => {
        const L = Math.round(seg.lenM * 100) / 100;
        const cnt = Math.max(0, Math.round(seg.count));
        if (L <= 0 || cnt <= 0) return;
        netRequiredLenM += L * cnt;
        if (L <= stockL + 1e-6) {
          for (let i = 0; i < cnt; i++) pieces.push(Math.min(stockL, L));
        } else {
          // Split long bar into full stock bars + overlapped remainder piece
          const step = Math.max(0.5, stockL - lapM);
          const extraSplices = Math.ceil((L - stockL) / step);
          const remRaw = L - extraSplices * step;
          const remPiece = Math.round(Math.min(stockL, Math.max(0.1, remRaw)) * 100) / 100;
          fullBarsFromLong += extraSplices * cnt;
          splices += extraSplices * cnt;
          for (let i = 0; i < cnt; i++) pieces.push(remPiece);
        }
      });

      // First-Fit Decreasing (FFD) bin packing
      pieces.sort((a, b) => b - a);
      const bins = [];
      for (let i = 0; i < pieces.length; i++) {
        const len = pieces[i];
        let placed = false;
        for (let b = 0; b < bins.length; b++) {
          if (bins[b].rem + 1e-6 >= len) {
            bins[b].cuts.push(len);
            bins[b].used += len;
            bins[b].rem = Math.max(0, stockL - bins[b].used);
            placed = true;
            break;
          }
        }
        if (!placed) {
          bins.push({ cuts: [len], used: len, rem: Math.max(0, stockL - len) });
        }
      }

      // Group identical cutting patterns for foreman-friendly display
      const patternMap = new Map();
      if (fullBarsFromLong > 0) {
        const fullKey = stockL.toFixed(2) + "|FULL";
        patternMap.set(fullKey, {
          count: fullBarsFromLong,
          cuts: [stockL],
          used: stockL,
          rem: 0,
          isFullSplice: true
        });
      }
      bins.forEach((b) => {
        const key = b.cuts.map((x) => x.toFixed(2)).join("+");
        const ex = patternMap.get(key);
        if (ex) ex.count += 1;
        else patternMap.set(key, { count: 1, cuts: b.cuts.slice(), used: b.used, rem: b.rem, isFullSplice: false });
      });

      const patterns = Array.from(patternMap.values()).sort((a, b) => b.count - a.count || a.rem - b.rem);
      const totalStockBars = fullBarsFromLong + bins.length;
      const totalStockLenM = totalStockBars * stockL;
      const totalCutLenM = fullBarsFromLong * stockL + bins.reduce((s, b) => s + b.used, 0);
      let reuseM = 0;
      let scrapM = 0;
      bins.forEach((b) => {
        if (b.rem >= 1.0) reuseM += b.rem;
        else scrapM += b.rem;
      });
      const cutWastePct = totalStockLenM > 0 ? ((totalStockLenM - netRequiredLenM) / totalStockLenM) * 100 : 0;
      const netKg = netRequiredLenM * unitW;
      const stockKg = totalStockLenM * unitW;

      grandStockBars += totalStockBars;
      grandNetKg += netKg;
      grandStockKg += stockKg;
      grandReuseM += reuseM;
      grandScrapM += scrapM;
      grandSplices += splices;

      groups.push({
        d, stockL, lapM, splices, patterns, totalStockBars,
        totalStockLenM, totalCutLenM, netRequiredLenM,
        netKg, stockKg, reuseM, scrapM, cutWastePct
      });
    });

    const grandWastePct = grandStockKg > 0 ? ((grandStockKg - grandNetKg) / grandStockKg) * 100 : 0;
    return {
      stockL, lapMult, groups,
      grandStockBars, grandNetKg, grandStockKg,
      grandReuseM, grandScrapM, grandSplices, grandWastePct
    };
  }

  function formatCutPatternText(cuts) {
    const counts = [];
    cuts.forEach((c) => {
      const lbl = c.toFixed(2);
      const last = counts[counts.length - 1];
      if (last && last.lbl === lbl) last.n += 1;
      else counts.push({ lbl, n: 1 });
    });
    return counts.map((x) => (x.n > 1 ? (x.n + "×" + x.lbl + "m") : (x.lbl + "m"))).join(" + ");
  }

  function syncRbWasteChips(val) {
    const num = Number(val);
    document.querySelectorAll("[data-rb-waste]").forEach((btn) => {
      btn.classList.toggle("is-active", Math.abs(Number(btn.dataset.rbWaste) - num) < 0.01);
    });
  }

  function renderRebarCuttingPlan(geo, wastePct) {
    const box = $("rbCutPlanBody");
    if (!box) return;
    if (!rbWorkingItems.length) {
      box.innerHTML = '<div style="font-size:11.5px;color:#94a3b8;">Thêm các dòng thép ở bảng trên để hệ thống tự động ghép cắt tối ưu theo cây chuẩn 11,7 m.</div>';
      return;
    }
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    const lapD = Math.max(20, Number($("rbLapFactorD") ? $("rbLapFactorD").value : 40) || 40);
    const plan = computeRebarCuttingPlan(rbWorkingItems, geo, stockL, lapD);
    if (!plan.groups.length) {
      box.innerHTML = '<div style="font-size:11.5px;color:#94a3b8;">Chưa có thanh thép hợp lệ (chiều dài > 0) để lập sơ đồ cắt.</div>';
      return;
    }

    const kpiHtml =
      '<div class="rb-cut-kpi">' +
        '<span class="rb-cut-kpi-pill">🪵 Tổng cây cấp (' + plan.stockL.toFixed(1) + 'm): <strong style="color:#38bdf8;">' + plan.grandStockBars + ' cây</strong></span>' +
        '<span class="rb-cut-kpi-pill">⚖️ KL thép cấp (theo cây): <strong style="color:#4ade80;">' + plan.grandStockKg.toFixed(1) + ' kg (' + (plan.grandStockKg / 1000).toFixed(3) + ' T)</strong></span>' +
        '<span class="rb-cut-kpi-pill">📉 Hao hụt cắt thực tế: <strong style="color:' + (plan.grandWastePct <= wastePct + 1 ? '#4ade80' : '#fbbf24') + ';">' + plan.grandWastePct.toFixed(1) + '%</strong></span>' +
        '<span class="rb-cut-kpi-pill">♻️ Đề-xê tái dùng (≥1m): <strong style="color:#4ade80;">' + plan.grandReuseM.toFixed(1) + ' m</strong> · Phế liệu: <strong style="color:#fbbf24;">' + plan.grandScrapM.toFixed(1) + ' m</strong></span>' +
        (plan.grandSplices > 0 ? '<span class="rb-cut-kpi-pill">🔗 Mối nối chồng (' + plan.lapMult + 'd): <strong>' + plan.grandSplices + ' mối</strong></span>' : '') +
      '</div>';

    const groupsHtml = plan.groups.map((g) => {
      const rowsHtml = g.patterns.map((p, idx) => {
        const segVis = p.cuts.map((c) => {
          const wPct = Math.max(2, (c / g.stockL) * 100);
          return '<div class="rb-cut-seg" style="width:' + wPct.toFixed(2) + '%;" title="' + c.toFixed(2) + 'm"></div>';
        }).join("");
        const remPct = Math.max(0, (p.rem / g.stockL) * 100);
        const remCls = p.rem >= 1.0 ? "rb-cut-rem-reuse" : "rb-cut-rem-scrap";
        const remTag = p.rem < 0.01
          ? '<span style="color:#94a3b8;">0.00 m</span>'
          : (p.rem >= 1.0
            ? '<span class="rb-tag-reuse">' + p.rem.toFixed(2) + ' m (tái dùng)</span>'
            : '<span class="rb-tag-scrap">' + p.rem.toFixed(2) + ' m (đề-xê)</span>');
        return (
          '<tr>' +
            '<td style="width:42px;color:#94a3b8;">#' + (idx + 1) + '</td>' +
            '<td style="width:74px;"><strong style="color:#38bdf8;">' + p.count + ' cây</strong></td>' +
            '<td><strong>' + escapeHtml(formatCutPatternText(p.cuts)) + '</strong>' + (p.isFullSplice ? ' <small style="color:#94a3b8;">(cây nguyên nối chồng)</small>' : '') + '</td>' +
            '<td style="width:74px;">' + p.used.toFixed(2) + ' m</td>' +
            '<td style="width:128px;">' + remTag + '</td>' +
            '<td style="width:130px;"><div class="rb-cut-bar-vis">' + segVis + (remPct > 0.4 ? ('<div class="' + remCls + '" style="width:' + remPct.toFixed(2) + '%;"></div>') : '') + '</div></td>' +
          '</tr>'
        );
      }).join("");

      return (
        '<div class="rb-cut-group">' +
          '<div class="rb-cut-group-head">' +
            '<div><strong style="color:#f8fafc;">Ø' + g.d + '</strong> · Cần cấp <strong style="color:#38bdf8;">' + g.totalStockBars + ' cây ' + g.stockL.toFixed(1) + 'm</strong> (' + g.stockKg.toFixed(1) + ' kg cấp / ' + g.netKg.toFixed(1) + ' kg tịnh)</div>' +
            '<div style="color:#cbd5e1;">Hao hụt cắt: <strong style="color:' + (g.cutWastePct <= 5 ? '#4ade80' : '#fbbf24') + ';">' + g.cutWastePct.toFixed(1) + '%</strong> · Tái dùng: ' + g.reuseM.toFixed(1) + 'm · Đề-xê: ' + g.scrapM.toFixed(1) + 'm</div>' +
          '</div>' +
          '<div style="overflow-x:auto;">' +
            '<table class="rb-cut-table">' +
              '<thead><tr><th>Mẫu</th><th>Số cây</th><th>Tổ hợp cắt trên 1 cây ' + g.stockL.toFixed(1) + 'm</th><th>Tổng cắt</th><th>Phần dư / cây</th><th>Minh họa</th></tr></thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    box.innerHTML = kpiHtml + groupsHtml;
  }

  function renderRebarTakeoffBody() {
    const reg = state.regions.find((r) => r.id === rbActiveRegId) || null;
    const geo = getRegionGeoMeters(reg);
    const wastePct = Math.max(0, Number($("rbWastePct") ? $("rbWastePct").value : 2) || 0);
    syncRbWasteChips(wastePct);

    if ($("rbAreaVal")) $("rbAreaVal").textContent = geo.areaM2.toFixed(2) + " m²";
    if ($("rbDimsVal")) $("rbDimsVal").textContent = geo.lxM.toFixed(2) + " × " + geo.lyM.toFixed(2) + " m";
    if ($("rbPerimVal")) $("rbPerimVal").textContent = geo.perimM.toFixed(2) + " m";
    if ($("rbScaleVal")) $("rbScaleVal").textContent = "1pt = " + state.mmPerWorldPx.toFixed(2) + " mm (" + state.scaleSource + ")";

    // Detected rebar callouts inside zone
    const det = scanRebarCalloutsInRegion(reg);
    if ($("rbDetectedCount")) $("rbDetectedCount").textContent = det.length + " ký hiệu";
    if ($("rbDetectedChips")) {
      if (!det.length) {
        $("rbDetectedChips").innerHTML = '<span style="color:#64748b;font-size:11px;">Chưa quét thấy chữ ký hiệu thép (VD: Ø14a150, 6Ø20) trong vùng này — bạn có thể chọn Mẫu nhanh hoặc bấm ➕ Thêm dòng bên dưới.</span>';
      } else {
        $("rbDetectedChips").innerHTML = det.map((it, idx) =>
          '<button type="button" class="rb-chip" data-rb-add-det="' + idx + '" title="Bấm để thêm vào bảng bóc tách">➕ ' + escapeHtml(it.label) + ' <small style="opacity:0.75;">(' + escapeHtml(it.raw) + ')</small></button>'
        ).join("");
        $("rbDetectedChips").querySelectorAll("[data-rb-add-det]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const dItem = det[parseInt(btn.dataset.rbAddDet, 10)];
            if (!dItem) return;
            if (dItem.mode === "mesh") {
              rbWorkingItems.push({
                id: "rbi_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
                name: "Thép " + dItem.label + " (" + dItem.raw + ")",
                mode: "mesh", dir: "x", layers: 1, d: dItem.d, spacing: dItem.spacing, count: 10, cutLenM: Math.max(1, Number(geo.lxM.toFixed(2)))
              });
            } else {
              rbWorkingItems.push({
                id: "rbi_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
                name: "Gia cường " + dItem.label,
                mode: "bar", dir: "x", layers: 1, d: dItem.d, spacing: 150, count: dItem.count, cutLenM: dItem.cutLenM || Math.max(1, Number(geo.lxM.toFixed(2)))
              });
            }
            renderRebarTakeoffBody();
          });
        });
      }
    }

    const tbody = $("rbItemsTbody");
    if (!tbody) return;
    if (!rbWorkingItems.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:#94a3b8;padding:14px;">Chưa có dòng thép nào cho khu vực này — hãy bấm <b>Mẫu nhanh</b> hoặc <b>➕ Thêm thép lưới/rải</b> ở trên.</td></tr>';
    } else {
      tbody.innerHTML = rbWorkingItems.map((it, idx) => {
        const c = calcRebarRow(it, geo, wastePct);
        const isBar = it.mode === "bar";
        return (
          '<tr data-rb-idx="' + idx + '">' +
            '<td><input type="text" data-rb-f="name" value="' + escapeHtml(it.name || "") + '" placeholder="VD: Thép lớp trên X"></td>' +
            '<td><select data-rb-f="mode">' +
              '<option value="mesh"' + (!isBar ? " selected" : "") + '>Lưới/Rải</option>' +
              '<option value="bar"' + (isBar ? " selected" : "") + '>Thanh rời</option>' +
            '</select></td>' +
            '<td>' + (isBar
              ? '<input type="number" min="1" step="1" data-rb-f="count" value="' + (Number(it.count) || 1) + '" title="Số thanh">'
              : '<select data-rb-f="dir"><option value="xy"' + (it.dir === "xy" ? " selected" : "") + '>2 phương X+Y</option><option value="x"' + (it.dir === "x" ? " selected" : "") + '>Phương X</option><option value="y"' + (it.dir === "y" ? " selected" : "") + '>Phương Y</option></select>'
            ) + '</td>' +
            '<td>' + (isBar
              ? '<input type="number" min="0.1" step="0.1" data-rb-f="cutLenM" value="' + (Number(it.cutLenM) || 2) + '" title="Chiều dài cắt 1 thanh (m)">'
              : '<select data-rb-f="layers"><option value="1"' + (Number(it.layers) === 1 ? " selected" : "") + '>1 lớp</option><option value="2"' + (Number(it.layers) === 2 ? " selected" : "") + '>2 lớp</option></select>'
            ) + '</td>' +
            '<td><select data-rb-f="d">' +
              [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32].map((dv) => '<option value="' + dv + '"' + (Number(it.d) === dv ? " selected" : "") + '>Ø' + dv + '</option>').join("") +
            '</select></td>' +
            '<td>' + (isBar ? '<span style="color:#64748b;">—</span>' : '<input type="number" min="50" max="500" step="10" data-rb-f="spacing" value="' + (Number(it.spacing) || 150) + '">') + '</td>' +
            '<td><strong>' + c.totalLenM.toFixed(1) + '</strong><br><small style="color:#94a3b8;">' + c.barsCount + ' thanh</small></td>' +
            '<td><strong style="color:#4ade80;">' + c.weightKg.toFixed(1) + '</strong>' + (wastePct > 0 ? ('<br><small style="color:#94a3b8;">tịnh ' + c.netWeightKg.toFixed(1) + '</small>') : '') + '</td>' +
            '<td><div style="display:flex;align-items:center;gap:4px;"><span>' + c.bars117 + '</span><button type="button" class="btn-danger" data-rb-del="' + idx + '" style="padding:2px 5px;font-size:10px;">✕</button></div></td>' +
          '</tr>'
        );
      }).join("");

      tbody.querySelectorAll("tr[data-rb-idx]").forEach((tr) => {
        const idx = parseInt(tr.dataset.rbIdx, 10);
        const it = rbWorkingItems[idx];
        if (!it) return;
        tr.querySelectorAll("[data-rb-f]").forEach((el) => {
          const evName = el.tagName === "SELECT" ? "change" : "input";
          el.addEventListener(evName, () => {
            const f = el.dataset.rbF;
            if (f === "name" || f === "mode" || f === "dir") it[f] = el.value;
            else it[f] = Number(el.value) || 0;
            renderRebarTakeoffBody();
          });
        });
        const del = tr.querySelector("[data-rb-del]");
        if (del) del.addEventListener("click", () => {
          rbWorkingItems.splice(idx, 1);
          renderRebarTakeoffBody();
        });
      });
    }

    // Aggregate summary by diameter + net vs gross tonnage + TT 38/2026/TT-BXD estimated man-days
    const byD = {};
    let totNetKg = 0, totKg = 0, totNetLen = 0, totLen = 0, totBars117 = 0, estManDays = 0;
    rbWorkingItems.forEach((it) => {
      const c = calcRebarRow(it, geo, wastePct);
      if (!byD[c.d]) byD[c.d] = { netKg: 0, grossKg: 0 };
      byD[c.d].netKg += c.netWeightKg;
      byD[c.d].grossKg += c.weightKg;
      totNetKg += c.netWeightKg;
      totKg += c.weightKg;
      totNetLen += c.netLenM;
      totLen += c.totalLenM;
      totBars117 += c.bars117;
      // TT 38/2026/TT-BXD slab/foundation rebar norm: <=10mm ~12.5 công/tấn, <=18mm ~9.8 công/tấn, >18mm ~7.8 công/tấn
      const mdPerTon = c.d <= 10 ? 12.5 : (c.d <= 18 ? 9.8 : 7.8);
      estManDays += (c.weightKg / 1000) * mdPerTon;
    });
    const diamPills = Object.keys(byD).sort((a, b) => Number(a) - Number(b)).map((dk) =>
      '<span class="rb-diam-pill"><strong>Ø' + dk + '</strong>: ' + byD[dk].grossKg.toFixed(1) + ' kg' +
      (wastePct > 0 ? (' <small style="color:#94a3b8;">(tịnh ' + byD[dk].netKg.toFixed(1) + ')</small>') : '') + '</span>'
    ).join("");
    const kgPerM2 = geo.areaM2 > 0 ? (totKg / geo.areaM2) : 0;
    const wasteKg = Math.max(0, totKg - totNetKg);
    if ($("rbSummaryBar")) {
      $("rbSummaryBar").innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">' +
          '<div style="font-size:13px;">⚖️ KL dự trù (+' + wastePct + '% hao hụt): <strong style="color:#4ade80;">' + totKg.toFixed(1) + ' kg (' + (totKg / 1000).toFixed(3) + ' tấn)</strong>' +
            ' · <span style="font-size:12px;color:#cbd5e1;">KL tịnh: <b>' + totNetKg.toFixed(1) + ' kg</b> (+' + wasteKg.toFixed(1) + ' kg hao hụt)</span>' +
            (kgPerM2 > 0 ? (' · Hàm lượng: <strong style="color:#38bdf8;">' + kgPerM2.toFixed(1) + ' kg/m²</strong>') : '') + '</div>' +
          '<div style="font-size:12px;color:#cbd5e1;">📏 Tổng dài: <b>' + totLen.toFixed(1) + ' m</b> (tịnh ' + totNetLen.toFixed(1) + ' m) · 🪵 Ước tính: <b>' + totBars117 + ' cây</b> · 👷 TT 38/2026: <b>~' + estManDays.toFixed(1) + ' công</b></div>' +
        '</div>' +
        (diamPills ? ('<div class="rb-diam-pills">' + diamPills + '</div>') : '');
    }

    renderRebarCuttingPlan(geo, wastePct);
  }

  function openRebarTakeoffModal(regId) {
    const sel = $("rbZoneSelect");
    if (!sel) return;
    if (!state.regions.length) {
      sel.innerHTML = '<option value="">(Chưa có khu vực nào — bấm Khoanh khu vực mới)</option>';
      rbActiveRegId = "";
      rbWorkingItems = [];
      renderRebarTakeoffBody();
      openModal("modalRebarTakeoff");
      return;
    }
    const targetId = regId || (selectedType === "region" ? selectedId : "") || state.regions[state.regions.length - 1].id;
    rbActiveRegId = state.regions.some((r) => r.id === targetId) ? targetId : state.regions[0].id;
    sel.innerHTML = state.regions.map((r) => {
      const lay = getLayer(r.layerId);
      const area = worldAreaToM2(polyAreaWorld(r.points));
      return '<option value="' + escapeHtml(r.id) + '"' + (r.id === rbActiveRegId ? " selected" : "") + '>' +
        escapeHtml(r.name + " — " + (lay ? lay.name : "") + " (" + area.toFixed(1) + " m²)") + '</option>';
    }).join("");

    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    rbWorkingItems = (reg && Array.isArray(reg.rebarItems)) ? JSON.parse(JSON.stringify(reg.rebarItems)) : [];
    if ($("rbWastePct")) $("rbWastePct").value = String(reg && reg.rebarWastePct !== undefined ? reg.rebarWastePct : 2);
    if ($("rbStockLenM")) $("rbStockLenM").value = String(reg && reg.rebarStockLenM !== undefined ? reg.rebarStockLenM : 11.7);
    if ($("rbLapFactorD")) $("rbLapFactorD").value = String(reg && reg.rebarLapFactorD !== undefined ? reg.rebarLapFactorD : 40);
    renderRebarTakeoffBody();
    openModal("modalRebarTakeoff");
  }

  function applyRebarPreset(presetKey) {
    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    const geo = getRegionGeoMeters(reg);
    const defL = Math.max(2, Number(geo.lxM.toFixed(2)) || 4);
    const mk = (name, mode, dir, layers, d, spacing, count, cutLenM) => ({
      id: "rbi_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
      name, mode, dir, layers, d, spacing, count: count || 10, cutLenM: cutLenM || defL
    });
    if (presetKey === "slab_2l") {
      rbWorkingItems.push(mk("Thép sàn 2 lớp (X+Y)", "mesh", "xy", 2, 12, 150));
    } else if (presetKey === "reinf_b2") {
      rbWorkingItems.push(mk("Gia cường lớp trên phương X", "mesh", "x", 1, 14, 150));
      rbWorkingItems.push(mk("Gia cường lớp trên phương Y", "mesh", "y", 1, 16, 150));
    } else if (presetKey === "mat_18") {
      rbWorkingItems.push(mk("Thép đài móng / bè 2 lớp (X+Y)", "mesh", "xy", 2, 18, 150));
    } else if (presetKey === "wall_w250") {
      rbWorkingItems.push(mk("Thép đứng vách 2 mặt", "mesh", "y", 2, 14, 150));
      rbWorkingItems.push(mk("Thép ngang vách 2 mặt", "mesh", "x", 2, 12, 150));
    }
    renderRebarTakeoffBody();
  }

  function buildRebarZaloText() {
    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    const geo = getRegionGeoMeters(reg);
    const wastePct = Math.max(0, Number($("rbWastePct") ? $("rbWastePct").value : 2) || 0);
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    const lines = [
      "🔩 BẢNG BÓC TÁCH CỐT THÉP KHU VỰC: " + (reg ? reg.name : "Chưa chọn"),
      "📐 Diện tích: " + geo.areaM2.toFixed(2) + " m² (" + geo.lxM.toFixed(2) + "×" + geo.lyM.toFixed(2) + " m) | Hao hụt thép: " + wastePct + "%",
      "--------------------------------"
    ];
    let totNetKg = 0, totKg = 0, totBars = 0;
    const byD = {};
    rbWorkingItems.forEach((it, idx) => {
      const c = calcRebarRow(it, geo, wastePct);
      totNetKg += c.netWeightKg;
      totKg += c.weightKg; totBars += c.bars117;
      byD[c.d] = (byD[c.d] || 0) + c.weightKg;
      const spec = it.mode === "bar" ? (it.count + "Ø" + c.d + " L=" + it.cutLenM + "m") : ("Ø" + c.d + "a" + it.spacing + " (" + it.layers + " lớp " + String(it.dir || "xy").toUpperCase() + ")");
      lines.push((idx + 1) + ". " + (it.name || "Thép") + " — " + spec + ": " + c.totalLenM.toFixed(1) + " m = " + c.weightKg.toFixed(1) + " kg (tịnh " + c.netWeightKg.toFixed(1) + " kg · " + c.bars117 + " cây " + stockL.toFixed(1) + "m)");
    });
    lines.push("--------------------------------");
    lines.push("📊 Theo đường kính (+hao hụt): " + Object.keys(byD).sort((a, b) => Number(a) - Number(b)).map((d) => "Ø" + d + ": " + byD[d].toFixed(1) + " kg").join(" | "));
    lines.push("⚖️ KL TỊNH: " + totNetKg.toFixed(1) + " kg (" + (totNetKg / 1000).toFixed(3) + " T)");
    lines.push("⚖️ TỔNG DỰ TRÙ (+" + wastePct + "%): " + totKg.toFixed(1) + " kg (" + (totKg / 1000).toFixed(3) + " tấn) · " + totBars + " cây " + stockL.toFixed(1) + "m");
    return lines.join("\n");
  }

  function buildRebarCutPlanZaloText() {
    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    const geo = getRegionGeoMeters(reg);
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    const lapD = Math.max(20, Number($("rbLapFactorD") ? $("rbLapFactorD").value : 40) || 40);
    const plan = computeRebarCuttingPlan(rbWorkingItems, geo, stockL, lapD);
    const lines = [
      "✂️ SƠ ĐỒ TỐI ƯU CẮT THÉP CÂY " + plan.stockL.toFixed(1) + "M — " + (reg ? reg.name : "Khu vực chọn"),
      "📐 Vùng: " + geo.areaM2.toFixed(2) + " m² | Nối chồng: " + plan.lapMult + "d | Tổng cấp: " + plan.grandStockBars + " cây (" + plan.grandStockKg.toFixed(1) + " kg)",
      "📉 Hao hụt cắt thực tế: " + plan.grandWastePct.toFixed(1) + "% | Tái dùng (≥1m): " + plan.grandReuseM.toFixed(1) + " m | Phế liệu: " + plan.grandScrapM.toFixed(1) + " m",
      "--------------------------------"
    ];
    plan.groups.forEach((g) => {
      lines.push("🔹 Ø" + g.d + " — Cần " + g.totalStockBars + " cây " + g.stockL.toFixed(1) + "m (" + g.stockKg.toFixed(1) + " kg cấp / hao hụt cắt " + g.cutWastePct.toFixed(1) + "%):");
      g.patterns.forEach((p, idx) => {
        const remNote = p.rem < 0.01 ? "hết cây" : ("dư " + p.rem.toFixed(2) + "m" + (p.rem >= 1.0 ? " [tái dùng]" : " [đề-xê]"));
        lines.push("   " + (idx + 1) + ") " + p.count + " cây × [" + formatCutPatternText(p.cuts) + "] = " + p.used.toFixed(2) + "m (" + remNote + ")");
      });
    });
    return lines.join("\n");
  }

  function exportRebarCsv() {
    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    const geo = getRegionGeoMeters(reg);
    const wastePct = Math.max(0, Number($("rbWastePct") ? $("rbWastePct").value : 2) || 0);
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    if (!rbWorkingItems.length) { showToast("Chưa có dữ liệu thép để xuất CSV"); return; }
    const esc = (v) => '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"';
    const rows = [["Khu vực", "Hạng mục", "Kiểu", "ĐK (mm)", "Bước a (mm)", "Số lớp / Dài cắt", "Số thanh", "Dài tịnh (m)", "Hao hụt (%)", "Tổng dài (+HH) (m)", "KL tịnh (kg)", "KL dự trù (+HH) (kg)", "Cây " + stockL.toFixed(1) + "m"].map(esc).join(",")];
    rbWorkingItems.forEach((it) => {
      const c = calcRebarRow(it, geo, wastePct);
      rows.push([
        reg ? reg.name : "", it.name || "", it.mode === "bar" ? "Thanh rời" : ("Lưới " + String(it.dir || "xy").toUpperCase()),
        "Ø" + c.d, it.mode === "bar" ? "" : it.spacing, it.mode === "bar" ? (it.cutLenM + "m") : (it.layers + " lớp"),
        c.barsCount, c.netLenM.toFixed(2), wastePct, c.totalLenM.toFixed(2), c.netWeightKg.toFixed(2), c.weightKg.toFixed(2), c.bars117
      ].map(esc).join(","));
    });
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    deliverFileToUser(blob, "BocThep_" + sanitizeFilename(reg ? reg.name : "KhuVuc") + ".csv", "text/csv");
  }

  function exportRebarCutPlanCsv() {
    const reg = state.regions.find((r) => r.id === rbActiveRegId);
    const geo = getRegionGeoMeters(reg);
    const stockL = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
    const lapD = Math.max(20, Number($("rbLapFactorD") ? $("rbLapFactorD").value : 40) || 40);
    const plan = computeRebarCuttingPlan(rbWorkingItems, geo, stockL, lapD);
    if (!plan.groups.length) { showToast("Chưa có sơ đồ cắt cây để xuất CSV"); return; }
    const esc = (v) => '"' + String(v === undefined || v === null ? "" : v).replace(/"/g, '""') + '"';
    const rows = [[
      "Khu vực", "Đường kính", "Mẫu cắt", "Số cây chuẩn (" + plan.stockL.toFixed(1) + "m)",
      "Tổ hợp đoạn cắt trên 1 cây", "Tổng dài cắt / cây (m)", "Phần dư / cây (m)",
      "Phân loại dư", "Tổng dư mẫu (m)", "KL thép cấp (kg)", "Hao hụt cắt nhóm (%)"
    ].map(esc).join(",")];
    plan.groups.forEach((g) => {
      const unitW = steelUnitWeightKgPerM(g.d);
      g.patterns.forEach((p, idx) => {
        const cls = p.rem < 0.01 ? "Hết cây" : (p.rem >= 1.0 ? "Tái sử dụng (≥1m)" : "Phế liệu đề-xê");
        rows.push([
          reg ? reg.name : "", "Ø" + g.d, "#" + (idx + 1), p.count,
          formatCutPatternText(p.cuts), p.used.toFixed(2), p.rem.toFixed(2),
          cls, (p.rem * p.count).toFixed(2), (p.count * g.stockL * unitW).toFixed(2), g.cutWastePct.toFixed(2)
        ].map(esc).join(","));
      });
    });
    rows.push([
      "TỔNG CỘNG", "", "", plan.grandStockBars,
      "Tái dùng: " + plan.grandReuseM.toFixed(2) + "m | Phế liệu: " + plan.grandScrapM.toFixed(2) + "m",
      "", "", "", (plan.grandReuseM + plan.grandScrapM).toFixed(2),
      plan.grandStockKg.toFixed(2), plan.grandWastePct.toFixed(2)
    ].map(esc).join(","));
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    deliverFileToUser(blob, "ToiUuCatThep117m_" + sanitizeFilename(reg ? reg.name : "KhuVuc") + ".csv", "text/csv");
  }

  function bindUi() {
    // PDF file input
    $("pdfFileInput").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handlePdfFile(f);
      e.target.value = "";
    });
    $("btnDismissBanner").addEventListener("click", () => $("emptyBanner").classList.remove("is-open"));

    // Window drag-and-drop PDF
    window.addEventListener("dragover", (e) => { e.preventDefault(); $("dropOverlay").classList.add("is-open"); });
    window.addEventListener("dragleave", (e) => { if (e.target === $("dropOverlay") || !e.relatedTarget) $("dropOverlay").classList.remove("is-open"); });
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      $("dropOverlay").classList.remove("is-open");
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && (f.type === "application/pdf" || /\.(pdf|dwg|dxf|dfx)$/i.test(f.name))) handlePdfFile(f);
    });

    // Top bar
    $("btnTabDraw").addEventListener("click", () => switchTab("draw"));
    $("btnTabSplit").addEventListener("click", () => switchTab("split"));
    if ($("btnTabQc")) $("btnTabQc").addEventListener("click", () => switchTab("qc"));
    if ($("btnTabProgress")) $("btnTabProgress").addEventListener("click", () => switchTab("progress"));
    if ($("btnTabLabor")) $("btnTabLabor").addEventListener("click", () => switchTab("labor"));

    // Progress Tab controls
    if ($("btnProgAdd")) $("btnProgAdd").addEventListener("click", () => openProgressModal(null));
    if ($("btnProgLoadHorizonPlan")) $("btnProgLoadHorizonPlan").addEventListener("click", loadHorizonMeetingPlan);
    if ($("btnProgSyncLayers")) $("btnProgSyncLayers").addEventListener("click", () => syncLayersToProgressTasks(false));
    if ($("btnProgCopyZalo")) $("btnProgCopyZalo").addEventListener("click", async () => {
      const txt = buildProgressZaloSummary();
      try { await navigator.clipboard.writeText(txt); showToast("Đã copy báo cáo tiến độ Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnProgExportCsv")) $("btnProgExportCsv").addEventListener("click", exportProgressCsv);
    if ($("progSearchInput")) $("progSearchInput").addEventListener("input", renderProgressView);
    if ($("progStatusFilter")) $("progStatusFilter").addEventListener("change", renderProgressView);
    if ($("progSortSelect")) $("progSortSelect").addEventListener("change", renderProgressView);
    if ($("progPctInput")) $("progPctInput").addEventListener("input", () => {
      $("progPctVal").textContent = $("progPctInput").value + "%";
      const plan = parseFloat($("progPlanQtyInput").value) || 0;
      if (plan > 0) $("progDoneQtyInput").value = Number(((plan * (parseInt($("progPctInput").value, 10) || 0)) / 100).toFixed(2));
    });
    if ($("progLayerSelect")) $("progLayerSelect").addEventListener("change", () => {
      const lid = $("progLayerSelect").value;
      if (!lid) return;
      const l = getLayer(lid);
      if (!l) return;
      const st = layerStats(lid);
      if (!$("progNameInput").value.trim()) $("progNameInput").value = (l.note && l.note.itemName) || ("Phân khu lớp " + l.name);
      if (!$("progTeamInput").value.trim() && l.note && l.note.team) $("progTeamInput").value = l.note.team;
      if (st.totalM2 > 0) {
        $("progPlanQtyInput").value = Number(st.totalM2.toFixed(2));
        $("progUnitInput").value = "m²";
      }
    });
    if ($("btnProgSaveItem")) $("btnProgSaveItem").addEventListener("click", saveProgressModal);

    // Daily Labor Tab controls
    laborSelectedDate = todayIsoDate();
    if ($("laborDateInput")) {
      $("laborDateInput").value = laborSelectedDate;
      $("laborDateInput").addEventListener("change", () => {
        laborSelectedDate = $("laborDateInput").value || todayIsoDate();
        renderLaborView();
      });
    }
    if ($("btnLaborPrevDay")) $("btnLaborPrevDay").addEventListener("click", () => {
      laborSelectedDate = shiftIsoDate(laborSelectedDate || todayIsoDate(), -1);
      renderLaborView();
    });
    if ($("btnLaborNextDay")) $("btnLaborNextDay").addEventListener("click", () => {
      laborSelectedDate = shiftIsoDate(laborSelectedDate || todayIsoDate(), 1);
      renderLaborView();
    });
    if ($("btnLaborToday")) $("btnLaborToday").addEventListener("click", () => {
      laborSelectedDate = todayIsoDate();
      renderLaborView();
    });
    if ($("laborRangeMode")) $("laborRangeMode").addEventListener("change", renderLaborView);
    if ($("laborTeamFilter")) $("laborTeamFilter").addEventListener("change", renderLaborView);
    if ($("btnLaborAdd")) $("btnLaborAdd").addEventListener("click", () => openLaborModal(null));
    if ($("btnLaborCopyZalo")) $("btnLaborCopyZalo").addEventListener("click", async () => {
      const txt = buildLaborZaloSummary();
      try { await navigator.clipboard.writeText(txt); showToast("Đã copy báo cáo công nhật Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnLaborExportCsv")) $("btnLaborExportCsv").addEventListener("click", exportLaborCsv);
    if ($("laborTaskLinkSelect")) $("laborTaskLinkSelect").addEventListener("change", () => {
      const tid = $("laborTaskLinkSelect").value;
      const t = (state.progressTasks || []).find((x) => x.id === tid);
      if (t) {
        if (!$("laborWorkNameInput").value.trim()) $("laborWorkNameInput").value = t.name;
        if (!$("laborTeamInput").value.trim() && t.team) $("laborTeamInput").value = t.team;
        if (t.unit) $("laborUnitInput").value = t.unit;
        if ($("chkLaborSyncTask")) $("chkLaborSyncTask").checked = true;
        updateLaborLivePreview();
      }
    });
    populateLaborNormPresets();
    if ($("btnLaborNormTable")) $("btnLaborNormTable").addEventListener("click", openNormRefModal);

    // v2.0.18: Worker Directory & Group Photo Attendance bindings
    if ($("btnLaborWorkerDir")) $("btnLaborWorkerDir").addEventListener("click", openWorkerDirModal);
    if ($("btnLaborPhotoCheck")) $("btnLaborPhotoCheck").addEventListener("click", () => openPhotoAttendanceModal("in", laborSelectedDate));

    // v2.0.19: Monthly Attendance Summary Matrix bindings
    if ($("btnLaborMonthlyMatrix")) $("btnLaborMonthlyMatrix").addEventListener("click", () => openMonthlyAttendanceModal((laborSelectedDate || todayIsoDate()).slice(0, 7)));

    // v2.0.22: External Day-Labor Crew photo headcount bindings
    if ($("btnLaborExtCrew")) $("btnLaborExtCrew").addEventListener("click", () => openExternalCrewModal(null));
    if ($("btnEcShiftIn")) $("btnEcShiftIn").addEventListener("click", () => setEcShift("in"));
    if ($("btnEcShiftOut")) $("btnEcShiftOut").addEventListener("click", () => setEcShift("out"));
    if ($("btnEcMarkSkilled")) $("btnEcMarkSkilled").addEventListener("click", () => setEcDotType("skilled"));
    if ($("btnEcMarkHelper")) $("btnEcMarkHelper").addEventListener("click", () => setEcDotType("helper"));
    if ($("ecPhotoInput")) $("ecPhotoInput").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleEcPhotoUpload(f);
      e.target.value = "";
    });
    if ($("btnEcAutoCount")) $("btnEcAutoCount").addEventListener("click", autoCountFacesInEcPhoto);
    if ($("btnEcUndoDot")) $("btnEcUndoDot").addEventListener("click", () => {
      if (!ecDraft) return;
      const arr = ecShift === "out" ? ecDraft.outDots : ecDraft.inDots;
      if (arr && arr.length) { arr.pop(); drawEcCanvas(); syncCountsFromEcDots(); }
    });
    if ($("btnEcClearDots")) $("btnEcClearDots").addEventListener("click", () => {
      if (!ecDraft) return;
      if (ecShift === "out") ecDraft.outDots = [];
      else ecDraft.inDots = [];
      drawEcCanvas(); syncCountsFromEcDots();
    });
    if ($("btnEcAutoCalcHours")) $("btnEcAutoCalcHours").addEventListener("click", () => {
      const calc = calcEcHoursFromTimes(
        $("ecInTimeInput") ? $("ecInTimeInput").value : "07:00",
        $("ecOutTimeInput") ? $("ecOutTimeInput").value : "17:00",
        $("ecBreakHoursInput") ? $("ecBreakHoursInput").value : 1
      );
      if (calc) {
        if ($("ecRegHoursInput")) $("ecRegHoursInput").value = String(calc.regHours);
        if ($("ecOtHoursInput")) $("ecOtHoursInput").value = String(calc.otHours);
        updateEcLivePreview();
        showToast("Đã tính: " + calc.totalHours + " tiếng (" + calc.regHours + "h thường + " + calc.otHours + "h OT)");
      }
    });
    ["ecInTimeInput", "ecOutTimeInput", "ecBreakHoursInput"].forEach((id) => {
      if ($(id)) $(id).addEventListener("change", () => {
        const calc = calcEcHoursFromTimes(
          $("ecInTimeInput") ? $("ecInTimeInput").value : "07:00",
          $("ecOutTimeInput") ? $("ecOutTimeInput").value : "17:00",
          $("ecBreakHoursInput") ? $("ecBreakHoursInput").value : 1
        );
        if (calc) {
          if ($("ecRegHoursInput")) $("ecRegHoursInput").value = String(calc.regHours);
          if ($("ecOtHoursInput")) $("ecOtHoursInput").value = String(calc.otHours);
        }
        updateEcLivePreview();
      });
    });
    ["ecSkilledInput", "ecHelperInput", "ecOutCountInput", "ecRegHoursInput", "ecOtHoursInput", "ecOtMultInput", "ecOtSkilledInput", "ecOtHelperInput", "ecSkilledWageInput", "ecHelperWageInput"].forEach((id) => {
      if ($(id)) $(id).addEventListener("input", updateEcLivePreview);
    });
    if ($("btnEcAddBatch")) $("btnEcAddBatch").addEventListener("click", () => addEcOutBatch(false));
    if ($("btnEcAddRemainBatch")) $("btnEcAddRemainBatch").addEventListener("click", () => addEcOutBatch(true));
    if ($("ecBatchPhotoInput")) $("ecBatchPhotoInput").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!f || !ecDraft || !Array.isArray(ecDraft.outBatches)) return;
      const b = ecDraft.outBatches[ecBatchPhotoTargetIdx];
      if (!b) return;
      try {
        let dataUrl = await compressImageFileToDataUrl(f, 1024, 0.72);
        const dt = ($("ecDateInput") && $("ecDateInput").value) || todayIsoDate();
        const tn = ($("ecTeamNameInput") && $("ecTeamNameInput").value.trim()) || "Tổ tuyển ngoài";
        dataUrl = await stampWatermarkOnDataUrl(dataUrl, "HORIZON · " + dt + " " + (b.outTime || "17:00") + " · TAN CA ĐỢT " + (ecBatchPhotoTargetIdx + 1) + " · " + tn);
        b.photo = dataUrl;
        renderEcOutBatches();
        showToast("Đã gắn ảnh Đợt tan ca #" + (ecBatchPhotoTargetIdx + 1));
      } catch (_) {
        showToast("Không đọc được file ảnh");
      }
    });
    if ($("ecSkilledInput")) $("ecSkilledInput").addEventListener("input", updateEcBatchRecon);
    if ($("ecHelperInput")) $("ecHelperInput").addEventListener("input", updateEcBatchRecon);
    if ($("btnEcSave")) $("btnEcSave").addEventListener("click", saveExternalCrewModal);

    const ecCanvas = $("ecCountCanvas");
    if (ecCanvas) {
      ecCanvas.addEventListener("pointerdown", (ev) => {
        if (!ecLoadedImg || !ecDraft) return;
        ev.preventDefault();
        const rect = ecCanvas.getBoundingClientRect();
        const x = Math.max(0.01, Math.min(0.99, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        const y = Math.max(0.01, Math.min(0.99, (ev.clientY - rect.top) / Math.max(1, rect.height)));
        const arr = ecShift === "out" ? ecDraft.outDots : ecDraft.inDots;
        arr.push({ x, y, type: ecDotType });
        drawEcCanvas();
        syncCountsFromEcDots();
      });
    }

    if ($("maMonthInput")) $("maMonthInput").addEventListener("change", () => {
      if ($("maMonthInput").value) {
        maSelectedMonth = $("maMonthInput").value;
        renderMonthlyAttendanceMatrix();
      }
    });
    if ($("btnMaPrevMonth")) $("btnMaPrevMonth").addEventListener("click", () => {
      maSelectedMonth = shiftYearMonth(maSelectedMonth, -1);
      renderMonthlyAttendanceMatrix();
    });
    if ($("btnMaNextMonth")) $("btnMaNextMonth").addEventListener("click", () => {
      maSelectedMonth = shiftYearMonth(maSelectedMonth, 1);
      renderMonthlyAttendanceMatrix();
    });
    if ($("maTeamFilter")) $("maTeamFilter").addEventListener("change", renderMonthlyAttendanceMatrix);
    if ($("maCellMode")) $("maCellMode").addEventListener("change", renderMonthlyAttendanceMatrix);
    if ($("btnMaCopyZalo")) $("btnMaCopyZalo").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(buildMonthlyAttendanceZaloSummary()); showToast("Đã copy bảng tổng hợp chấm công tháng Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnMaExportCsv")) $("btnMaExportCsv").addEventListener("click", exportMonthlyAttendanceCsv);

    if ($("wdAvatarInput")) $("wdAvatarInput").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const dataUrl = await compressImageFileToDataUrl(f, 180, 0.72);
        updateWdAvatarPreview(dataUrl);
      } catch (_) {
        showToast("Không đọc được ảnh chân dung");
      }
    });
    if ($("btnWdAvatarClear")) $("btnWdAvatarClear").addEventListener("click", () => {
      if ($("wdAvatarInput")) $("wdAvatarInput").value = "";
      updateWdAvatarPreview("");
    });
    if ($("btnWdSave")) $("btnWdSave").addEventListener("click", saveWorkerFromForm);
    if ($("btnWdReset")) $("btnWdReset").addEventListener("click", resetWorkerForm);
    if ($("btnWdToggleBulk")) $("btnWdToggleBulk").addEventListener("click", () => {
      const w = $("wdBulkWrap");
      if (w) w.style.display = w.style.display === "none" ? "block" : "none";
    });
    if ($("btnWdBulkClose")) $("btnWdBulkClose").addEventListener("click", () => {
      if ($("wdBulkWrap")) $("wdBulkWrap").style.display = "none";
    });
    if ($("btnWdBulkImport")) $("btnWdBulkImport").addEventListener("click", bulkImportWorkers);
    if ($("wdSearchInput")) $("wdSearchInput").addEventListener("input", renderWorkerDirList);

    if ($("btnPaShiftIn")) $("btnPaShiftIn").addEventListener("click", () => setPaShift("in"));
    if ($("btnPaShiftOut")) $("btnPaShiftOut").addEventListener("click", () => setPaShift("out"));
    if ($("paDateInput")) $("paDateInput").addEventListener("change", () => {
      paCurrentDate = $("paDateInput").value || todayIsoDate();
      setPaShift(paCurrentShift);
    });
    if ($("paTimeInput")) $("paTimeInput").addEventListener("change", () => {
      const day = ensureAttendanceDay(paCurrentDate);
      const f = getActivePaShiftFields(day);
      day[f.timeKey] = $("paTimeInput").value || f.defaultTime;
      markDirty();
    });
    if ($("paTeamInput")) $("paTeamInput").addEventListener("input", () => {
      const day = ensureAttendanceDay(paCurrentDate);
      const f = getActivePaShiftFields(day);
      day[f.teamKey] = $("paTeamInput").value.trim();
      markDirty();
    });
    if ($("paPhotoInput")) $("paPhotoInput").addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handlePaPhotoUpload(f);
      e.target.value = "";
    });
    if ($("btnPaAutoDetect")) $("btnPaAutoDetect").addEventListener("click", autoDetectFacesInPaPhoto);
    if ($("btnPaClearCrops")) $("btnPaClearCrops").addEventListener("click", () => {
      const day = ensureAttendanceDay(paCurrentDate);
      const f = getActivePaShiftFields(day);
      if (!day[f.cropsKey].length) return;
      if (!window.confirm("Xóa toàn bộ khung tách của ca đang chọn?")) return;
      day[f.cropsKey] = [];
      markDirty();
      renderPaCropsList();
      drawPaCanvas();
    });
    if ($("btnPaOpenDir")) $("btnPaOpenDir").addEventListener("click", openWorkerDirModal);
    if ($("btnPaApplyAttendance")) $("btnPaApplyAttendance").addEventListener("click", applyPhotoAttendanceToDay);

    const paCanvas = $("paCropCanvas");
    if (paCanvas) {
      const getNormPt = (ev) => {
        const rect = paCanvas.getBoundingClientRect();
        const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
        return { x, y };
      };
      paCanvas.addEventListener("pointerdown", (ev) => {
        if (!paLoadedImage) return;
        ev.preventDefault();
        try { paCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
        const pt = getNormPt(ev);
        paDragState = { startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y };
        drawPaCanvas();
      });
      paCanvas.addEventListener("pointermove", (ev) => {
        if (!paDragState) return;
        ev.preventDefault();
        const pt = getNormPt(ev);
        paDragState.curX = pt.x;
        paDragState.curY = pt.y;
        drawPaCanvas();
      });
      const finishPaDrag = (ev) => {
        if (!paDragState) return;
        ev.preventDefault();
        const x = Math.min(paDragState.startX, paDragState.curX);
        const y = Math.min(paDragState.startY, paDragState.curY);
        const w = Math.abs(paDragState.curX - paDragState.startX);
        const h = Math.abs(paDragState.curY - paDragState.startY);
        paDragState = null;
        if (w >= 0.025 && h >= 0.025) {
          const box = { x, y, w, h };
          const thumb = cropRegionFromPaImage(box);
          const day = ensureAttendanceDay(paCurrentDate);
          const f = getActivePaShiftFields(day);
          day[f.cropsKey].push({
            id: "cr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5),
            box, thumb, workerId: "", label: ""
          });
          markDirty();
          renderPaCropsList();
        }
        drawPaCanvas();
      };
      paCanvas.addEventListener("pointerup", finishPaDrag);
      paCanvas.addEventListener("pointercancel", () => { paDragState = null; drawPaCanvas(); });
    }

    if ($("normRefSearchInput")) $("normRefSearchInput").addEventListener("input", renderNormRefList);
    if ($("normRefGroupFilter")) $("normRefGroupFilter").addEventListener("change", renderNormRefList);
    if ($("laborNormPreset")) $("laborNormPreset").addEventListener("change", () => {
      const refId = $("laborNormPreset").value;
      const ref = LABOR_NORM_REFS.find((x) => x.id === refId);
      if (!ref) {
        if ($("laborNormHint")) $("laborNormHint").textContent = "Quy đổi từ định mức dự toán cơ bản TT 38/2026/TT-BXD (có thể chỉnh tay theo điều kiện hiện trường).";
        return;
      }
      $("laborNormInput").value = ref.normPerManDay;
      $("laborUnitInput").value = ref.unit;
      if (!$("laborWorkNameInput").value.trim()) $("laborWorkNameInput").value = ref.name;
      if ($("laborNormHint")) $("laborNormHint").textContent = "[" + ref.code + "] Hao phí chuẩn: " + ref.manDaysPerUnit + " (" + ref.refNote + ")";
      updateLaborLivePreview();
    });
    ["laborWorkersInput", "laborHoursInput", "laborOtWorkersInput", "laborOtHoursInput", "laborOtMultInput", "laborWageInput", "laborQtyDoneInput", "laborUnitInput", "laborNormInput"].forEach((id) => {
      if ($(id)) $(id).addEventListener("input", updateLaborLivePreview);
    });
    document.querySelectorAll(".ot-preset-btn[data-ot-mult]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if ($("laborOtMultInput")) $("laborOtMultInput").value = btn.dataset.otMult;
        updateLaborLivePreview();
      });
    });
    if ($("btnLaborSaveItem")) $("btnLaborSaveItem").addEventListener("click", saveLaborModal);
    $("btnUndo").addEventListener("click", doUndo);
    $("btnRedo").addEventListener("click", doRedo);
    $("btnDeleteMenu").addEventListener("click", () => openModal("modalDelete"));
    $("btnSave").addEventListener("click", () => { renderSavedDocs(); renderCheckpoints(); openModal("modalSave"); });
    $("btnDrawExport").addEventListener("click", openDrawExportModal);
    $("btnCloud").addEventListener("click", () => { syncCloudModalFields(); openModal("modalCloud"); });

    // Supabase Cloud modal controls
    $("btnToggleCloudKey").addEventListener("click", () => {
      const inp = $("cloudKeyInput");
      inp.type = (inp.type === "password") ? "text" : "password";
    });
    $("btnCloudToggleSql").addEventListener("click", () => {
      $("cloudSqlBox").value = SUPABASE_SETUP_SQL;
      $("cloudSqlWrap").classList.toggle("is-open");
    });
    $("btnCloudCopySql").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
        showToast("Đã copy đoạn SQL cài đặt Supabase!");
      } catch (_) {
        $("cloudSqlBox").select();
        showToast("Hãy bôi đen & copy đoạn SQL bên dưới");
      }
    });
    $("btnCloudTestSave").addEventListener("click", async () => {
      const url = normalizeSupabaseUrl($("cloudUrlInput").value);
      const anonKey = ($("cloudKeyInput").value || "").trim();
      const roomKey = ($("cloudRoomInput").value || "").trim();
      const deviceName = ($("cloudDeviceInput").value || "").trim() || detectDeviceLabel();
      if (!url || !/^https?:\/\//i.test(url)) { showToast("Supabase Project URL không hợp lệ"); return; }
      if (!anonKey) { showToast("Vui lòng nhập Supabase Anon Key"); return; }
      if (roomKey.length < 4) { showToast("Mã phòng / dự án cần tối thiểu 4 ký tự"); return; }
      cloudCfg = Object.assign(defaultCloudCfg(), {
        enabled: true,
        url,
        anonKey,
        roomKey,
        deviceName,
        autoSync: $("chkCloudAuto").checked,
        syncPdf: $("chkCloudSyncPdf").checked,
        lastSyncAt: 0
      });
      saveCloudCfg();
      const res = await cloudPullAll({ silent: false });
      if (res.ok) {
        startCloudAutoPoll();
        // Push local work if we have regions/PDF not yet on cloud
        if (state.pdfKey !== SCRATCH_PDF_KEY || state.regions.length > 0 || state.inks.length > 0) {
          await cloudPushDoc(state, { silent: true });
        }
        syncCloudModalFields();
      } else {
        cloudCfg.enabled = false;
        saveCloudCfg();
      }
    });
    $("btnCloudPush").addEventListener("click", () => cloudPushDoc(state, { silent: false }));
    $("btnCloudPull").addEventListener("click", () => cloudPullAll({ silent: false, force: true }));
    $("btnCloudDisconnect").addEventListener("click", () => {
      if (!window.confirm("Ngắt kết nối Supabase Cloud trên thiết bị này? (Dữ liệu đã lưu cục bộ vẫn giữ nguyên)")) return;
      clearInterval(cloudPollTimer);
      clearTimeout(cloudPushTimer);
      cloudCfg.enabled = false;
      saveCloudCfg();
      syncCloudModalFields();
      showToast("Đã ngắt kết nối Cloud trên thiết bị này");
    });
    $("btnCloudGenLink").addEventListener("click", async () => {
      try {
        const tmpCfg = {
          url: $("cloudUrlInput").value,
          anonKey: $("cloudKeyInput").value,
          roomKey: $("cloudRoomInput").value,
          autoSync: $("chkCloudAuto").checked,
          syncPdf: $("chkCloudSyncPdf").checked
        };
        const code = encodeCloudLink(tmpCfg);
        $("cloudLinkBox").value = code;
        try { await navigator.clipboard.writeText(code); showToast("Đã tạo & copy mã HZC1 — gửi sang máy khác để nối nhanh!"); }
        catch (_) { showToast("Đã tạo mã HZC1 trong ô bên dưới"); }
      } catch (err) {
        showToast(err.message, 3500);
      }
    });
    $("btnCloudApplyLink").addEventListener("click", async () => {
      try {
        const parsed = decodeCloudLink($("cloudLinkBox").value);
        cloudCfg = Object.assign(defaultCloudCfg(), parsed, {
          enabled: true,
          deviceName: ($("cloudDeviceInput").value || "").trim() || detectDeviceLabel()
        });
        saveCloudCfg();
        syncCloudModalFields();
        const res = await cloudPullAll({ silent: false, force: true });
        if (res.ok) startCloudAutoPoll();
      } catch (err) {
        showToast("Lỗi mã HZC1: " + err.message, 4000);
      }
    });
    window.addEventListener("focus", () => {
      if (isCloudReady() && cloudCfg.autoSync && !isDirty && draftPoints.length === 0 && !gestureState) {
        cloudPullAll({ silent: true }).catch(() => {});
      }
    });
    window.addEventListener("online", () => {
      if (isCloudReady() && cloudCfg.autoSync) {
        if (isDirty) cloudPushDoc(state, { silent: true }).catch(() => {});
        else cloudPullAll({ silent: true }).catch(() => {});
      }
    });
    $("btnNotes").addEventListener("click", () => openNotesModal(null));
    if ($("btnQcGallery")) $("btnQcGallery").addEventListener("click", () => { renderQcGallery(); openModal("modalQcGallery"); });
    if ($("btnQcLoadLayersInModal")) $("btnQcLoadLayersInModal").addEventListener("click", loadQcInspectionLayers);
    if ($("qcLayerFilter")) $("qcLayerFilter").addEventListener("change", renderQcGallery);
    if ($("qcStatusFilter")) $("qcStatusFilter").addEventListener("change", renderQcGallery);

    // v2.0.20: RBAC Role Access, Punch-list PDF & In-App User Guide bindings
    if ($("btnRoleSwitch")) $("btnRoleSwitch").addEventListener("click", openRoleAccessModal);
    if ($("btnRoleSaveOperator")) $("btnRoleSaveOperator").addEventListener("click", () => {
      roleCfg.operatorName = ($("roleOperatorNameInput") ? $("roleOperatorNameInput").value : "").trim();
      saveRoleCfg();
      applyRolePermissions();
      renderRoleAccessModal();
      showToast("Đã lưu tên cán bộ: " + (roleCfg.operatorName || "(trống)"));
    });
    if ($("btnRoleSetPin")) $("btnRoleSetPin").addEventListener("click", () => {
      if (!requirePerm("cloud_admin", "đặt/đổi mã PIN phân quyền")) return;
      const pin = ($("rolePinInput") ? $("rolePinInput").value : "").trim();
      if (pin.length < 4) { showToast("Mã PIN cần tối thiểu 4 ký tự"); return; }
      roleCfg.pin = pin;
      saveRoleCfg();
      if ($("rolePinInput")) $("rolePinInput").value = "";
      renderRoleAccessModal();
      showToast("🔒 Đã đặt mã PIN bảo vệ phân quyền!");
    });
    if ($("btnRoleClearPin")) $("btnRoleClearPin").addEventListener("click", () => {
      if (!requirePerm("cloud_admin", "gỡ mã PIN phân quyền")) return;
      roleCfg.pin = "";
      saveRoleCfg();
      renderRoleAccessModal();
      showToast("🔓 Đã gỡ mã PIN phân quyền");
    });
    if ($("btnHelpGuide")) $("btnHelpGuide").addEventListener("click", () => openUserGuideModal("overview"));
    document.querySelectorAll("#guideTabsRow [data-guide-tab]").forEach((btn) => {
      btn.addEventListener("click", () => openUserGuideModal(btn.dataset.guideTab));
    });
    if ($("btnQcExportPdf")) $("btnQcExportPdf").addEventListener("click", exportQcPunchListPdf);
    applyRolePermissions();

    if ($("btnQcCopyZalo")) $("btnQcCopyZalo").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(buildQcZaloReport()); showToast("Đã copy báo cáo nghiệm thu Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("inlineNotePhotoInput")) $("inlineNotePhotoInput").addEventListener("change", async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      for (const f of files) {
        if (pendingInlinePhotos.length >= 4) { showToast("Tối đa 4 ảnh cho mỗi điểm kiểm tra"); break; }
        try {
          const dataUrl = await compressImageFileToDataUrl(f, 900, 0.72);
          pendingInlinePhotos.push({ id: "ph_" + Date.now() + "_" + Math.random().toString(36).slice(2, 5), dataUrl, takenAt: Date.now() });
        } catch (err) {
          showToast("Không thể nén ảnh: " + err.message);
        }
      }
      if ($("inlineNoteStatus") && $("inlineNoteStatus").value === "info" && pendingInlinePhotos.length > 0) {
        $("inlineNoteStatus").value = "open";
      }
      e.target.value = "";
      renderInlinePhotoThumbs();
    });
    $("btnSpen").addEventListener("click", () => { updateSpenUiFromState(); openModal("modalSpen"); });
    $("btnSearchToggle").addEventListener("click", () => {
      const open = $("searchBar").classList.toggle("is-open");
      $("loupeWrap").style.top = open ? "56px" : "8px";
      if (open) $("searchInput").focus();
    });
    $("btnZoomH2").addEventListener("click", zoomH2);

    // Search
    $("btnSearchGo").addEventListener("click", () => runPdfSearch($("searchInput").value));
    $("searchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") runPdfSearch($("searchInput").value); });
    $("btnSearchNext").addEventListener("click", () => {
      if (!searchHits.length) return;
      searchIndex = (searchIndex + 1) % searchHits.length;
      focusSearchHit(searchIndex);
    });
    $("btnSearchClose").addEventListener("click", () => {
      $("searchBar").classList.remove("is-open");
      $("loupeWrap").style.top = "8px";
      searchHits = []; renderUiSvg();
    });

    // HUD
    
    $("btnLabelMode").addEventListener("click", () => {
      const order = ["off", "compact", "full"];
      state.labelMode = order[(order.indexOf(state.labelMode) + 1) % order.length];
      updateLabelBtn(); renderUiSvg(); markDirty(true);
    });
    $("btnLegendToggle").addEventListener("click", () => {
      state.showLegend = !state.showLegend; renderLegend(); markDirty(true);
    });
    $("btnLegendClose").addEventListener("click", () => {
      state.showLegend = false; renderLegend(); markDirty(true);
    });
    if ($("cadBlockSelect")) $("cadBlockSelect").addEventListener("change", (e) => applyCadViewMode(e.target.value));
    $("btnDarkToggle").addEventListener("click", () => {
      state.darkCad = !state.darkCad;
      state.blendMode = state.darkCad ? "screen" : "multiply";
      updateDarkBtn();
      if (cadDoc && !pdfPage) renderCadBase();
      renderOverlaySvg(); updateLoupe(); markDirty(true);
    });
    $("btnZoomOut").addEventListener("click", () => {
      const r = $("stage").getBoundingClientRect(); zoomAt(r.width * 0.5, r.height * 0.5, 1 / 1.25);
    });
    $("btnZoomIn").addEventListener("click", () => {
      const r = $("stage").getBoundingClientRect(); zoomAt(r.width * 0.5, r.height * 0.5, 1.25);
    });
    $("btnZoomFit").addEventListener("click", zoomFit);
    $("scaleStrip").addEventListener("click", () => { renderAutoCalReport(); openModal("modalScale"); });

    // Bottom tools
    document.querySelectorAll(".tool-btn").forEach((btn) => {
      btn.addEventListener("click", () => { cal2PtMode = false; setTool(btn.dataset.tool); });
    });

    // Aim precision bar
    $("btnAimCommit").addEventListener("click", () => {
      updateHoverFromCenter();
      if (hoverWorld) commitPoint(hoverWorld);
    });
    const nudge = (dx, dy) => { state.view.panX -= dx; state.view.panY -= dy; updateHoverFromCenter(); applyViewTransform(); };
    $("btnNudgeL").addEventListener("click", () => nudge(-1, 0));
    $("btnNudgeR").addEventListener("click", () => nudge(1, 0));
    $("btnNudgeU").addEventListener("click", () => nudge(0, -1));
    $("btnNudgeD").addEventListener("click", () => nudge(0, 1));
    const toggleOrtho = () => {
      orthoLock = !orthoLock;
      syncSnapOrthoButtons();
      renderUiSvg();
    };
    const toggleSnap = () => {
      snapEnabled = !snapEnabled;
      syncSnapOrthoButtons();
      renderUiSvg();
    };
    $("btnToggleOrtho").addEventListener("click", toggleOrtho);
    $("btnToggleSnap").addEventListener("click", toggleSnap);

    // Polygon action bar
    $("btnPolyFinish").addEventListener("click", finishPolygon);
    $("btnPolyBack").addEventListener("click", doUndo);
    $("btnPolyOrtho").addEventListener("click", toggleOrtho);
    $("btnPolyCancel").addEventListener("click", () => {
      clearDraft(); updatePolyBar(); updateLassoBar(); renderUiSvg(); updateUndoRedoBtns();
    });

    // Hybrid Lasso action bar
    $("btnLassoFree").addEventListener("click", () => setLassoMode("freehand"));
    $("btnLassoStraight").addEventListener("click", () => setLassoMode("straight"));
    $("btnLassoSnap").addEventListener("click", toggleSnap);
    $("btnLassoOrtho").addEventListener("click", toggleOrtho);
    $("btnLassoFinish").addEventListener("click", finishPolygon);

    // Ink / Direct Keyboard Note bar & inline editor (v2.0.14)
    if ($("btnInkPen")) $("btnInkPen").addEventListener("click", () => setInkMode("pen"));
    if ($("btnInkKeyboard")) $("btnInkKeyboard").addEventListener("click", () => setInkMode("keyboard"));
    if ($("inkTextSizeSelect")) $("inkTextSizeSelect").addEventListener("change", (e) => {
      state.inkTextSize = (e.target.value === "sm" || e.target.value === "lg") ? e.target.value : "md";
      markDirty(false);
    });
    if ($("inlineNoteSize")) $("inlineNoteSize").addEventListener("change", (e) => {
      state.inkTextSize = (e.target.value === "sm" || e.target.value === "lg") ? e.target.value : "md";
      if ($("inkTextSizeSelect")) $("inkTextSizeSelect").value = state.inkTextSize;
    });
    if ($("btnInlineNoteSave")) $("btnInlineNoteSave").addEventListener("click", commitInlineNoteEditor);
    if ($("btnInlineNoteCancel")) $("btnInlineNoteCancel").addEventListener("click", closeInlineNoteEditor);
    if ($("btnInlineNoteDel")) $("btnInlineNoteDel").addEventListener("click", () => {
      if (!pendingInlineNote || !pendingInlineNote.editPinId) { closeInlineNoteEditor(); return; }
      $("inlineNoteInput").value = "";
      commitInlineNoteEditor();
    });
    if ($("inlineNoteInput")) $("inlineNoteInput").addEventListener("keydown", (e) => {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); commitInlineNoteEditor(); }
      else if (e.key === "Escape") { e.preventDefault(); closeInlineNoteEditor(); }
    });
    $("btnLassoBack").addEventListener("click", doUndo);
    $("btnLassoCancel").addEventListener("click", () => {
      clearDraft(); updateLassoBar(); renderUiSvg(); updateUndoRedoBtns();
    });

    // Selection bar
    $("selLayerQuick").addEventListener("change", (e) => {
      const targetLay = getLayer(e.target.value);
      if (selectedType === "region") {
        const reg = state.regions.find((r) => r.id === selectedId);
        if (reg) {
          pushHistory();
          reg.layerId = e.target.value;
          if (targetLay && !targetLay.visible) targetLay.visible = true;
          renderAll(); markDirty(true);
        }
      } else if (selectedType === "pin") {
        const pin = state.pins.find((p) => p.id === selectedId);
        if (pin) {
          pushHistory();
          pin.layerId = e.target.value;
          if (targetLay && !targetLay.visible) targetLay.visible = true;
          renderAll(); markDirty(true);
        }
      }
    });
    $("selPatternQuick").addEventListener("change", (e) => {
      const reg = state.regions.find((r) => r.id === selectedId);
      if (reg) { pushHistory(); reg.pattern = e.target.value; renderOverlaySvg(); markDirty(true); }
    });
    if ($("btnRebarTakeoffTop")) $("btnRebarTakeoffTop").addEventListener("click", () => openRebarTakeoffModal(selectedType === "region" ? selectedId : ""));
    if ($("btnSelRebar")) $("btnSelRebar").addEventListener("click", () => {
      if (selectedType === "region" && selectedId) openRebarTakeoffModal(selectedId);
      else openRebarTakeoffModal("");
    });
    if ($("rbZoneSelect")) $("rbZoneSelect").addEventListener("change", () => {
      rbActiveRegId = $("rbZoneSelect").value;
      const reg = state.regions.find((r) => r.id === rbActiveRegId);
      rbWorkingItems = (reg && Array.isArray(reg.rebarItems)) ? JSON.parse(JSON.stringify(reg.rebarItems)) : [];
      if ($("rbWastePct")) $("rbWastePct").value = String(reg && reg.rebarWastePct !== undefined ? reg.rebarWastePct : 2);
      if ($("rbStockLenM")) $("rbStockLenM").value = String(reg && reg.rebarStockLenM !== undefined ? reg.rebarStockLenM : 11.7);
      if ($("rbLapFactorD")) $("rbLapFactorD").value = String(reg && reg.rebarLapFactorD !== undefined ? reg.rebarLapFactorD : 40);
      renderRebarTakeoffBody();
    });
    if ($("rbWastePct")) $("rbWastePct").addEventListener("input", renderRebarTakeoffBody);
    document.querySelectorAll("[data-rb-waste]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if ($("rbWastePct")) $("rbWastePct").value = btn.dataset.rbWaste;
        renderRebarTakeoffBody();
      });
    });
    if ($("rbStockLenM")) $("rbStockLenM").addEventListener("input", renderRebarTakeoffBody);
    if ($("rbLapFactorD")) $("rbLapFactorD").addEventListener("change", renderRebarTakeoffBody);
    if ($("btnRbCopyCutZalo")) $("btnRbCopyCutZalo").addEventListener("click", async () => {
      if (!rbWorkingItems.length) { showToast("Chưa có dữ liệu thép để copy sơ đồ cắt"); return; }
      try { await navigator.clipboard.writeText(buildRebarCutPlanZaloText()); showToast("✂️ Đã copy sơ đồ cắt cây 11.7m gửi Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnRbExportCutCsv")) $("btnRbExportCutCsv").addEventListener("click", exportRebarCutPlanCsv);
    if ($("btnRbDrawNewZone")) $("btnRbDrawNewZone").addEventListener("click", () => {
      pendingRebarAfterDraw = true;
      closeModal("modalRebarTakeoff");
      switchTab("draw");
      setTool("rect");
      showToast("✏️ Hãy kéo khoanh 1 khu vực trên bản vẽ (Chữ nhật hoặc đổi sang Đa giác) — bảng bóc thép sẽ tự mở ngay khi khép vùng!", 4800);
    });
    if ($("btnRbAddMeshRow")) $("btnRbAddMeshRow").addEventListener("click", () => {
      rbWorkingItems.push({ id: "rbi_" + Date.now(), name: "Thép lưới khu vực", mode: "mesh", dir: "xy", layers: 1, d: 12, spacing: 150, count: 10, cutLenM: 3 });
      renderRebarTakeoffBody();
    });
    if ($("btnRbAddBarRow")) $("btnRbAddBarRow").addEventListener("click", () => {
      const reg = state.regions.find((r) => r.id === rbActiveRegId);
      const geo = getRegionGeoMeters(reg);
      rbWorkingItems.push({ id: "rbi_" + Date.now(), name: "Thép gia cường", mode: "bar", dir: "x", layers: 1, d: 16, spacing: 150, count: 10, cutLenM: Math.max(1, Number(geo.lxM.toFixed(2)) || 3) });
      renderRebarTakeoffBody();
    });
    document.querySelectorAll("[data-rb-preset]").forEach((btn) => {
      btn.addEventListener("click", () => applyRebarPreset(btn.dataset.rbPreset));
    });
    if ($("btnRbSave")) $("btnRbSave").addEventListener("click", () => {
      const reg = state.regions.find((r) => r.id === rbActiveRegId);
      if (!reg) { showToast("Hãy chọn hoặc khoanh 1 khu vực trước khi lưu"); return; }
      reg.rebarItems = JSON.parse(JSON.stringify(rbWorkingItems));
      reg.rebarWastePct = Math.max(0, Number($("rbWastePct") ? $("rbWastePct").value : 2) || 0);
      reg.rebarStockLenM = Math.max(3, Number($("rbStockLenM") ? $("rbStockLenM").value : 11.7) || 11.7);
      reg.rebarLapFactorD = Math.max(20, Number($("rbLapFactorD") ? $("rbLapFactorD").value : 40) || 40);
      persistStateNow({ pushCloudNow: true });
      showToast("✅ Đã lưu bảng bóc tách thép cho [" + reg.name + "]!");
    });
    if ($("btnRbCopyZalo")) $("btnRbCopyZalo").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(buildRebarZaloText()); showToast("Đã copy bảng thống kê thép Zalo!"); }
      catch (_) { showToast("Không copy tự động được — hãy kiểm tra quyền clipboard"); }
    });
    if ($("btnRbExportCsv")) $("btnRbExportCsv").addEventListener("click", exportRebarCsv);
    if ($("btnRbPushProgress")) $("btnRbPushProgress").addEventListener("click", () => {
      const reg = state.regions.find((r) => r.id === rbActiveRegId);
      const geo = getRegionGeoMeters(reg);
      const wastePct = Math.max(0, Number($("rbWastePct") ? $("rbWastePct").value : 2) || 0);
      let totKg = 0;
      let totNetKg = 0;
      rbWorkingItems.forEach((it) => {
        const c = calcRebarRow(it, geo, wastePct);
        totKg += c.weightKg;
        totNetKg += c.netWeightKg;
      });
      if (totKg <= 0) { showToast("Chưa có khối lượng thép để đẩy sang Tiến độ"); return; }
      if (!Array.isArray(state.progressTasks)) state.progressTasks = [];
      state.progressTasks.unshift({
        id: "pt_rb_" + Date.now(),
        name: "Gia công & lắp dựng cốt thép — " + (reg ? reg.name : "Khu vực chọn"),
        layerId: reg ? reg.layerId : state.activeLayerId,
        team: "Tổ sắt thép",
        status: "Đang chờ",
        progress: 0,
        planQty: Number((totKg / 1000).toFixed(3)),
        doneQty: 0,
        unit: "tấn",
        startDate: todayIsoDate(),
        endDate: shiftIsoDate(todayIsoDate(), 3),
        note: "Bóc tách khu vực (" + geo.areaM2.toFixed(1) + " m², KL tịnh " + totNetKg.toFixed(1) + " kg + " + wastePct + "% hao hụt = " + totKg.toFixed(1) + " kg)",
        updatedAt: Date.now()
      });
      persistStateNow({ pushCloudNow: true });
      showToast("📊 Đã đẩy " + (totKg / 1000).toFixed(3) + " tấn thép sang tab Tiến độ!");
    });

    $("btnSelRename").addEventListener("click", () => {
      if (selectedType === "region") {
        const reg = state.regions.find((r) => r.id === selectedId);
        if (reg) {
          const n = window.prompt("Tên mới cho vùng:", reg.name);
          if (n && n.trim()) { pushHistory(); reg.name = n.trim(); updateSelectionBar(); renderUiSvg(); markDirty(true); }
        }
      } else if (selectedType === "pin") {
        const pin = state.pins.find((p) => p.id === selectedId);
        if (pin) openInlineNoteEditor({ x: pin.x, y: pin.y }, pin);
      }
    });
    $("btnSelDup").addEventListener("click", () => {
      const reg = state.regions.find((r) => r.id === selectedId);
      if (reg) {
        pushHistory();
        const copy = {
          id: "reg_" + Date.now(),
          name: "Vùng " + state.nextRegionSeq++,
          layerId: reg.layerId,
          pattern: reg.pattern,
          points: reg.points.map((p) => ({ x: p.x + 25, y: p.y + 25 }))
        };
        state.regions.push(copy);
        selectedId = copy.id;
        renderAll(); markDirty(true);
      }
    });
    $("btnSelDel").addEventListener("click", () => {
      if (!selectedId) return;
      pushHistory();
      if (selectedType === "region") state.regions = state.regions.filter((r) => r.id !== selectedId);
      if (selectedType === "pin") state.pins = state.pins.filter((p) => p.id !== selectedId);
      selectedId = null; selectedType = null;
      renderAll(); markDirty(true);
    });
    $("btnSelClose").addEventListener("click", () => { selectedId = null; selectedType = null; updateSelectionBar(); renderUiSvg(); });

    // Modal close buttons & backdrop click
    document.querySelectorAll("[data-close]").forEach((b) => {
      b.addEventListener("click", () => closeModal(b.dataset.close));
    });
    document.querySelectorAll(".modal-overlay").forEach((ov) => {
      ov.addEventListener("click", (e) => { if (e.target === ov) ov.classList.remove("is-open"); });
    });

    // Layer manager global controls
    document.querySelectorAll("#defaultPatternGrid [data-pat]").forEach((b) => {
      b.addEventListener("click", () => {
        state.activePattern = b.dataset.pat;
        document.querySelectorAll("#defaultPatternGrid [data-pat]").forEach((x) => x.classList.toggle("is-active", x === b));
        markDirty(true);
      });
    });
    $("chkAutoFill").addEventListener("change", (e) => { state.autoFill = e.target.checked; markDirty(true); });
    $("selBlendMode").addEventListener("change", (e) => { state.blendMode = e.target.value; renderOverlaySvg(); markDirty(true); });
    $("btnShowAllLayersInModal").addEventListener("click", showAllLayers);
    $("btnAddLayerInModal").addEventListener("click", () => { addNewLayer(); renderLayerManager(); });
    if ($("btnLoadQcLayers")) $("btnLoadQcLayers").addEventListener("click", loadQcInspectionLayers);

    // Notes Zalo copy
    $("btnCopyZalo").addEventListener("click", async () => {
      const txt = buildZaloSummary();
      try {
        await navigator.clipboard.writeText(txt);
        showToast("Đã copy bảng tổng hợp Zalo!");
      } catch (_) {
        window.prompt("Copy đoạn văn bản sau:", txt);
      }
    });

    // Save / Checkpoints / JSON / HZN1
    $("btnForceSave").addEventListener("click", () => persistState(true));
    $("btnCreateCkpt").addEventListener("click", () => {
      try {
        const name = ($("ckptNameInput").value || "").trim() || ("Mốc " + new Date().toLocaleTimeString("vi-VN"));
        const arr = getCheckpoints();
        arr.unshift({
          name,
          pdfKey: state.pdfKey,
          pdfName: state.pdfName || "",
          time: new Date().toLocaleString("vi-VN"),
          regionCount: state.regions.length,
          payload: JSON.parse(JSON.stringify(state))
        });
        // Keep up to 15 checkpoints per PDF and 40 total across PDFs
        let curPdfCount = 0;
        const trimmed = arr.filter((item) => {
          if (item.pdfKey === state.pdfKey) {
            curPdfCount++;
            return curPdfCount <= 15;
          }
          return true;
        }).slice(0, 40);
        const ok = safeLsSet(LS_CKPT_KEY, JSON.stringify(trimmed));
        if (!ok) {
          showToast("Bộ nhớ trình duyệt đầy — hãy xuất .horizon.json hoặc xóa mốc cũ", 4500);
          return;
        }
        $("ckptNameInput").value = "";
        renderCheckpoints();
        showToast("Đã lưu mốc cho bản vẽ này: " + name);
      } catch (err) {
        showToast("Lỗi lưu mốc: " + (err && err.message ? err.message : "không xác định"), 4500);
      }
    });
    $("btnExportJson").addEventListener("click", () => {
      try {
        const jsonText = JSON.stringify(state, null, 2);
        const baseName = state.pdfName ? sanitizeFilename(state.pdfName.replace(/\.pdf$/i, "")) : "horizon_project";
        const fname = baseName + "_" + new Date().toISOString().slice(0, 10) + ".horizon.json";
        if (isIosDevice()) {
          const bytes = new TextEncoder().encode(jsonText);
          closeModal("modalSave");
          openFileReadyModal(bytes, "application/json", fname);
          return;
        }
        const blob = new Blob([jsonText], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        triggerAnchorDownload(url, fname);
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
        showToast("Đã tải file .horizon.json");
      } catch (_) { showToast("Không xuất được file — hãy dùng nút Copy mã HZN1"); }
    });
    $("importJsonInput").addEventListener("change", async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        pushHistory();
        const applied = importProjectObject(obj, { fromExternalFile: true });
        if (applied !== false) {
          closeModal("modalSave");
          showToast("Đã nhập dự án: " + f.name);
        }
      } catch (err) { showToast("Lỗi file JSON: " + err.message); }
      e.target.value = "";
    });
    $("btnGenCode").addEventListener("click", async () => {
      try {
        const code = encodeBase64Utf8(JSON.stringify(state));
        $("backupCodeBox").value = code;
        try { await navigator.clipboard.writeText(code); showToast("Đã tạo & copy mã HZN1 (" + code.length + " ký tự)"); }
        catch (_) { showToast("Đã tạo mã HZN1 trong ô bên dưới"); }
      } catch (err) {
        showToast("Lỗi tạo mã HZN1: " + (err && err.message ? err.message : "dữ liệu quá lớn"), 4500);
      }
    });
    $("btnRestoreCode").addEventListener("click", () => {
      try {
        const jsonStr = decodeBase64Utf8($("backupCodeBox").value);
        pushHistory();
        const applied = importProjectObject(JSON.parse(jsonStr), { fromExternalFile: true });
        if (applied !== false) {
          closeModal("modalSave");
          showToast("Đã khôi phục dự án từ mã HZN1!");
        }
      } catch (err) { showToast("Mã không hợp lệ: " + err.message); }
    });

    // S Pen controls
    document.querySelectorAll("[data-spen-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        const p = b.dataset.spenPreset;
        state.spen.preset = p;
        if (p === "spen") { state.spen.onlyPenDraw = true; state.spen.airView = true; state.spen.pressureSmooth = true; state.spen.aimMode = "off"; }
        if (p === "touch_pc") { state.spen.onlyPenDraw = false; state.spen.aimMode = "auto"; }
        if (p === "auto") { state.spen.onlyPenDraw = false; state.spen.airView = true; state.spen.aimMode = "auto"; }
        updateSpenUiFromState(); updateCrosshairUi(); markDirty(true);
      });
    });
    $("chkOnlyPen").addEventListener("change", (e) => { state.spen.onlyPenDraw = e.target.checked; markDirty(true); });
    $("chkAirView").addEventListener("change", (e) => { state.spen.airView = e.target.checked; markDirty(true); });
    $("chkPressureSmooth").addEventListener("change", (e) => { state.spen.pressureSmooth = e.target.checked; markDirty(true); });
    $("selBarrelAction").addEventListener("change", (e) => { state.spen.barrelAction = e.target.value; markDirty(true); });
    $("selAimMode").addEventListener("change", (e) => { state.spen.aimMode = e.target.value; updateCrosshairUi(); markDirty(true); });

    // Delete modal actions
    $("btnDelSelected").addEventListener("click", () => {
      if (!selectedId) { showToast("Chưa chọn vùng nào"); return; }
      pushHistory();
      if (selectedType === "region") state.regions = state.regions.filter((r) => r.id !== selectedId);
      if (selectedType === "pin") state.pins = state.pins.filter((p) => p.id !== selectedId);
      selectedId = null; selectedType = null;
      closeModal("modalDelete"); renderAll(); markDirty(true);
    });
    $("btnDelActiveLayerItems").addEventListener("click", () => {
      const l = getLayer(state.activeLayerId);
      if (!window.confirm("Xóa toàn bộ vùng, nét viết và ghim thuộc lớp " + l.name + "?")) return;
      pushHistory();
      state.regions = state.regions.filter((r) => r.layerId !== l.id);
      state.inks = state.inks.filter((k) => k.layerId !== l.id);
      state.pins = state.pins.filter((p) => p.layerId !== l.id);
      closeModal("modalDelete"); renderAll(); markDirty(true);
    });
    $("btnDelAllInk").addEventListener("click", () => {
      pushHistory(); state.inks = []; closeModal("modalDelete"); renderAll(); markDirty(true); showToast("Đã xóa tất cả nét viết tay");
    });
    $("btnResetAll").addEventListener("click", () => {
      if (!window.confirm("Xóa toàn bộ vùng màu, nét viết và ghim để vẽ lại từ đầu? (Giữ nguyên file PDF)")) return;
      pushHistory();
      state.regions = []; state.inks = []; state.pins = []; state.nextRegionSeq = 1;
      selectedId = null; selectedType = null; clearDraft();
      closeModal("modalDelete"); renderAll(); markDirty(true); showToast("Đã làm sạch để vẽ lại từ đầu");
    });

    // Scale calibration modal
    document.querySelectorAll("#scalePresets [data-mm]").forEach((b) => {
      b.addEventListener("click", () => {
        calTargetMm = parseFloat(b.dataset.mm);
        document.querySelectorAll("#scalePresets [data-mm]").forEach((x) => x.classList.toggle("btn-primary", x === b));
      });
    });
    $("btnStartCal2Pt").addEventListener("click", () => {
      cal2PtMode = true; clearDraft();
      closeModal("modalScale");
      setTool("measure");
      showToast("Chấm 2 điểm cách nhau " + calTargetMm.toLocaleString("vi-VN") + " mm", 3000);
    });
    $("btnAutoCalAgain").addEventListener("click", async () => {
      if (!pdfPage) { showToast("Chưa nạp PDF"); return; }
      await extractPdfTextAndAutoCalibrate(true);
    });
    $("btnApplyScale").addEventListener("click", () => {
      const v = parseFloat($("manualMmInput").value);
      if (v > 0) {
        state.mmPerWorldPx = v;
        state.scaleSource = "Chỉnh tay";
        updateScaleStrip(); renderUiSvg(); markDirty(true);
        closeModal("modalScale");
        showToast("Đã cập nhật tỉ lệ: 1pt = " + v.toFixed(4) + " mm");
      }
    });

    // Separated layers view controls
    $("splitPdfOpacity").addEventListener("input", renderSplitView);
    $("splitCropMode").addEventListener("change", renderSplitView);
    $("splitIncludeLegend").addEventListener("change", renderSplitView);
    $("btnSplitExportAll").addEventListener("click", () => {
      if (isIosDevice()) {
        showToast("Trên iPhone, hãy bấm '📄 Xuất PDF' để gộp tất cả các lớp thành 1 file PDF hoặc tải từng ảnh lẻ bên dưới", 4500);
        return;
      }
      const opac = parseInt($("splitPdfOpacity").value, 10);
      const incLeg = $("splitIncludeLegend").checked;
      showToast("Đang xuất " + state.layers.length + " bản PNG siêu nét...");
      (async () => {
        for (let i = 0; i < state.layers.length; i++) {
          const l = state.layers[i];
          const off = document.createElement("canvas");
          await renderLayerHighResToCanvas(off, l, opac, incLeg, 2800);
          downloadCanvasPng(off, "horizon_" + (i + 1) + "_" + sanitizeFilename(l.name) + ".png");
          await new Promise((r) => setTimeout(r, 250));
        }
      })();
    });
    $("btnSplitExportPdf").addEventListener("click", exportSplitMultiPagePdf);
    $("btnSplitPrint").addEventListener("click", () => {
      document.body.classList.remove("printing-draw");
      window.print();
    });

    // Draw Export PDF / Print modal controls
    ["drawExpQuality", "drawExpCrop", "drawExpPaper", "drawExpLayers", "drawExpIncludeLegend", "drawExpShowLabels", "drawExpLightPaper"].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener("change", scheduleDrawExportPreview);
    });
    if ($("drawExpPdfOpacity")) {
      $("drawExpPdfOpacity").addEventListener("input", scheduleDrawExportPreview);
    }
    $("btnDrawExportPdf").addEventListener("click", exportDrawPdf);
    $("btnDrawPrintNow").addEventListener("click", printDrawSheetNow);
    $("btnDrawExportPng").addEventListener("click", exportDrawCompositePng);

    // Mobile / iOS Ready-to-Save modal actions (fresh user gesture -> guaranteed Share Sheet / Download)
    $("btnFileReadyShare").addEventListener("click", async () => {
      if (!pendingExport) return;
      try {
        const file = new File([pendingExport.bytes], pendingExport.filename, { type: pendingExport.mime });
        if (navigator.canShare && !navigator.canShare({ files: [file] })) {
          throw new Error("Trình duyệt không hỗ trợ chia sẻ tệp");
        }
        await navigator.share({ files: [file], title: pendingExport.filename });
      } catch (err) {
        if (err && err.name === "AbortError") return;
        showToast("Không mở được bảng Chia sẻ — hãy bấm '⬇️ Tải thẳng về máy' bên dưới", 4000);
      }
    });
    $("btnFileReadyDownload").addEventListener("click", () => {
      if (!pendingExport) return;
      triggerAnchorDownload(pendingExport.downloadUrl, pendingExport.filename);
      showToast("Đã gửi yêu cầu tải về: " + pendingExport.filename, 3200);
    });
    $("btnFileReadyPreview").addEventListener("click", () => {
      if (!pendingExport) return;
      const a = document.createElement("a");
      a.href = pendingExport.viewUrl;
      a.target = "_blank";
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { try { document.body.removeChild(a); } catch (_) {} }, 100);
    });

    // Ensure browser Ctrl+P / File->Print from Draw tab prints the composite drawing cleanly
    window.addEventListener("beforeprint", () => {
      if (!document.body.classList.contains("printing-draw") && !$("viewSplit").classList.contains("is-open")) {
        try {
          const off = document.createElement("canvas");
          renderCompositeToCanvas(off, Object.assign(getDrawExportOptions(), { targetW: 1600, highResPdf: false }));
          $("printSheetImg").src = off.toDataURL("image/jpeg", 0.92);
          document.body.classList.add("printing-draw");
        } catch (_) {}
      }
    });
    window.addEventListener("afterprint", () => {
      document.body.classList.remove("printing-draw");
    });

    // Keyboard shortcuts (desktop)
    window.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        if (!$("viewSplit").classList.contains("is-open")) {
          e.preventDefault();
          openDrawExportModal();
        }
        return;
      }
      if (e.key === "Escape") {
        clearDraft(); closeInlineNoteEditor(); selectedId = null; selectedType = null;
        document.querySelectorAll(".modal-overlay.is-open").forEach((m) => m.classList.remove("is-open"));
        updatePolyBar(); updateLassoBar(); updateInkBar(); updateSelectionBar(); updateUndoRedoBtns(); renderUiSvg(); return;
      }
      if (e.key === "Enter" && (currentTool === "polygon" || currentTool === "lasso") && draftPoints.length >= 3) { finishPolygon(); return; }
      const keyMap = { v: "edit", h: "pan", p: "polygon", r: "rect", l: "lasso", g: "bucket", m: "measure", t: "text", i: "ink" };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) setTool(mapped);
    });

    window.addEventListener("resize", () => {
      updateCrosshairUi();
      renderUiSvg();
      scheduleHiResRender();
    });
  }

  // Expose safe read/debug API for automated QA agents
  window.__HORIZON_DEBUG__ = {
    version: "2.0.36",
    getSpotlightTargets: () => spotlightTargets.slice(),
    openExternalCrewModal,
    calcExternalCrewMetrics,
    renderExternalCrewBoard,
    ROLE_DEFS,
    hasPerm,
    openRoleAccessModal,
    openUserGuideModal,
    exportQcPunchListPdf,
    openMonthlyAttendanceModal,
    computeMonthlyAttendanceData,
    openWorkerDirModal,
    openPhotoAttendanceModal,
    renderAttendanceBoard,
    LABOR_NORM_REFS,
    HORIZON_BB3012_TASKS,
    QC_INSPECTION_LAYERS,
    loadHorizonMeetingPlan,
    loadQcInspectionLayers,
    renderQcGallery,
    setInkMode,
    openInlineNoteEditor,
    closeInlineNoteEditor,
    getState: () => JSON.parse(JSON.stringify(state)),
    getMetrics: () => ({
      pdfKey: state.pdfKey,
      pdfName: state.pdfName,
      regionCount: state.regions.length,
      inkCount: state.inks.length,
      pinCount: state.pins.length,
      layerCount: state.layers.length,
      progressTaskCount: (state.progressTasks || []).length,
      laborLogCount: (state.laborLogs || []).length,
      workerCount: (state.workerDirectory || []).length,
      attendanceDayCount: Object.keys(state.attendanceDays || {}).length,
      mmPerWorldPx: state.mmPerWorldPx,
      hasPdf: !!pdfPage,
      currentTab,
      currentTool,
      lassoMode: state.lassoMode,
      inkMode: state.inkMode,
      inkTextSize: state.inkTextSize,
      draftCount: draftPoints.length,
      labelMode: state.labelMode,
      isDirty
    }),
    getTransform: () => ({ ...state.view, baseCanvasScale }),
    getSavedDocs: () => Object.values(getSavedDocsMap()).map((d) => ({
      pdfKey: d.pdfKey, pdfName: d.pdfName, regionCount: d.regionCount, inkCount: d.inkCount, updatedAt: d.updatedAt
    })),
    computePdfKey,
    switchToSavedPdf,
    deleteSavedPdf,
    switchTab,
    syncLayersToProgressTasks,
    getProgressSummary,
    getLaborSummary,
    calcLaborMetrics,
    buildProgressZaloSummary,
    buildLaborZaloSummary,
    setTool,
    setLassoMode,
    zoomFit,
    zoomH2,
    importProjectObject,
    encodeBase64Utf8,
    decodeBase64Utf8,
    buildZaloSummary,
    setSpenSettings: (patch) => {
      Object.assign(state.spen, patch || {});
      updateSpenUiFromState(); updateCrosshairUi(); markDirty(true);
    },
    loadPdfArrayBuffer: async (arrayBuf, name) => {
      await loadPdfBufferInternal(arrayBuf, name || "loaded.pdf", { silentToast: true });
    },
    openDrawExportModal,
    buildDrawPdfBytes,
    buildDrawVectorPdfBytes,
    buildSplitVectorPdfBytes,
    buildPdfFromJpegPages,
    isIosDevice,
    openFileReadyModal,
    getCloudConfig: () => Object.assign({}, cloudCfg || defaultCloudCfg(), { anonKey: (cloudCfg && cloudCfg.anonKey) ? "***" : "" }),
    encodeCloudLink,
    decodeCloudLink,
    cloudPushDoc,
    cloudPullAll,
    showAllLayers,
    resetAll: () => {
      state = createInitialState();
      pdfDoc = null; pdfPage = null; pdfArrayBuffer = null; pdfTextCache = [];
      historyStack = []; redoStack = [];
      selectedId = null; selectedType = null; clearDraft();
      renderAll(); drawFallbackCadGrid(); zoomFit();
    }
  };


  // =========================================================================
  // 14B. HORIZONTAL SCROLLABLE TOOLBARS WITH WHEEL, DRAG & CHEVRONS (v2.0.26)
  // =========================================================================
  function initHorizontalScrollBars() {
    const barIds = ["topBar", "colorRow", "toolRow"];
    barIds.forEach((id) => {
      const el = $(id);
      if (!el || el.dataset.hbarInit === "1") return;
      el.dataset.hbarInit = "1";

      // Wrap bar so left/right floating scroll arrows stay pinned at the edges
      const wrap = document.createElement("div");
      wrap.className = "hbar-wrap";
      el.parentNode.insertBefore(wrap, el);
      wrap.appendChild(el);

      const btnL = document.createElement("button");
      btnL.type = "button";
      btnL.className = "hbar-arrow hbar-arrow-left";
      btnL.setAttribute("aria-label", "Trượt sang trái");
      btnL.textContent = "‹";

      const btnR = document.createElement("button");
      btnR.type = "button";
      btnR.className = "hbar-arrow hbar-arrow-right";
      btnR.setAttribute("aria-label", "Trượt sang phải");
      btnR.textContent = "›";

      wrap.appendChild(btnL);
      wrap.appendChild(btnR);

      const updateArrows = () => {
        const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
        const hasOverflow = maxScroll > 6;
        btnL.classList.toggle("is-visible", hasOverflow && el.scrollLeft > 4);
        btnR.classList.toggle("is-visible", hasOverflow && el.scrollLeft < maxScroll - 4);
      };

      btnL.addEventListener("click", (ev) => {
        ev.stopPropagation();
        el.scrollBy({ left: -Math.max(140, Math.round(el.clientWidth * 0.55)), behavior: "smooth" });
      });
      btnR.addEventListener("click", (ev) => {
        ev.stopPropagation();
        el.scrollBy({ left: Math.max(140, Math.round(el.clientWidth * 0.55)), behavior: "smooth" });
      });

      // Translate vertical mouse wheel to horizontal scroll over toolbar
      el.addEventListener("wheel", (ev) => {
        if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX) && el.scrollWidth > el.clientWidth + 2) {
          ev.preventDefault();
          el.scrollLeft += ev.deltaY;
          updateArrows();
        }
      }, { passive: false });

      // Mouse drag-to-scroll on desktop with click threshold
      let dragActive = false, dragStartX = 0, dragStartLeft = 0, dragMoved = false;
      el.addEventListener("mousedown", (ev) => {
        if (ev.button !== 0 || el.scrollWidth <= el.clientWidth + 2) return;
        dragActive = true;
        dragMoved = false;
        dragStartX = ev.clientX;
        dragStartLeft = el.scrollLeft;
      });
      window.addEventListener("mousemove", (ev) => {
        if (!dragActive) return;
        const dx = ev.clientX - dragStartX;
        if (Math.abs(dx) > 6) dragMoved = true;
        if (dragMoved) {
          el.scrollLeft = dragStartLeft - dx;
          updateArrows();
        }
      });
      window.addEventListener("mouseup", () => {
        dragActive = false;
      });
      el.addEventListener("click", (ev) => {
        if (dragMoved) {
          ev.preventDefault();
          ev.stopPropagation();
          dragMoved = false;
        }
      }, true);

      el.addEventListener("scroll", updateArrows, { passive: true });
      window.addEventListener("resize", updateArrows);
      if (typeof ResizeObserver === "function") {
        try { new ResizeObserver(updateArrows).observe(el); } catch (_) {}
      }
      if (typeof MutationObserver === "function") {
        try { new MutationObserver(updateArrows).observe(el, { childList: true, subtree: false }); } catch (_) {}
      }
      setTimeout(updateArrows, 60);
    });
  }

  async function boot() {
    // Restore newest state from BOTH localStorage and IndexedDB (mobile quota-safe v2.0.24)
    let restoredView = false;
    let lsObj = null;
    const saved = safeLsGet(LS_STATE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.layers) && parsed.layers.length > 0) lsObj = parsed;
      } catch (_) {}
    }
    let idbObj = null;
    try {
      const idbRec = await loadStateFromIdb();
      if (idbRec && idbRec.state && Array.isArray(idbRec.state.layers) && idbRec.state.layers.length > 0) {
        idbObj = idbRec.state;
      }
    } catch (_) {}

    const lsTs = lsObj ? (Number(lsObj.updatedAt) || 0) : -1;
    const idbTs = idbObj ? (Number(idbObj.updatedAt) || 0) : -1;
    const chosenObj = (idbObj && idbTs >= lsTs) ? idbObj : lsObj;
    if (chosenObj) {
      try {
        const res = normalizeProjectState(chosenObj);
        state = res.normalized;
        restoredView = res.hasValidView;
        const infoEl = $("autoSaveInfo");
        if (infoEl) {
          infoEl.textContent = "Đã khôi phục · " + state.regions.length +
            " vùng, " + state.inks.length + " nét";
        }
      } catch (_) {}
    }

    // Flush any pending unsaved changes immediately when mobile browser backgrounds or closes tab
    const flushPendingOnLeave = () => {
      if (isDirty) {
        try { persistStateNow({ pushCloudNow: true }); } catch (_) {}
      }
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPendingOnLeave();
    });
    window.addEventListener("pagehide", flushPendingOnLeave);

    updateDarkBtn();
    bindStageEvents();
    bindUi();
    initHorizontalScrollBars();
    initSpenTestPad();
    updateSpenUiFromState();
    updateLabelBtn();
    updateScaleStrip();
    drawFallbackCadGrid();
    renderAll();
    if (restoredView) applyViewTransform();
    else zoomFit();
    const hiddenBoot = state.layers.filter((l) => !l.visible).length;
    if (hiddenBoot > 0) {
      showToast("Đang ẩn " + hiddenBoot + " lớp màu — bấm '👁️ Hiện hết' ở thanh màu để bật lại", 4200);
    }

    // Restore saved PDF blob from IndexedDB & bind workspace to its exact pdfKey
    try {
      let storedPdf = (state.pdfKey && state.pdfKey !== SCRATCH_PDF_KEY)
        ? await loadPdfBlob(state.pdfKey)
        : null;
      if (!storedPdf) {
        storedPdf = await loadPdfBlob();
      }
      if (storedPdf && storedPdf.data) {
        const okLib = await ensurePdfJs();
        if (okLib) {
          const storedKey = storedPdf.pdfKey || computePdfKey(storedPdf.data, storedPdf.name);
          const storedLower = String(storedPdf.name || "").toLowerCase();
          if (storedLower.endsWith(".dxf") || storedLower.endsWith(".dwg")) {
            await loadCadBufferInternal(storedPdf.data.slice(0), storedPdf.name, storedLower.endsWith(".dwg") ? "dwg" : "dxf", { skipSaveBlob: true });
            return;
          }
          pdfDoc = await window.pdfjsLib.getDocument({ data: storedPdf.data.slice(0) }).promise;
          pdfPage = await pdfDoc.getPage(1);
          pdfArrayBuffer = storedPdf.data.slice(0);

          // Seamless migration from v2.0.4 (no pdfKey saved yet) or sync with matching saved doc
          const savedDocs = getSavedDocsMap();
          if (!state.pdfKey || state.pdfKey === SCRATCH_PDF_KEY) {
            state.pdfKey = storedKey;
            state.pdfName = storedPdf.name || state.pdfName || "saved.pdf";
            await savePdfBlob(storedPdf.data, state.pdfName, storedKey);
            saveDocToRegistry(state);
            safeLsSet(LS_STATE_KEY, JSON.stringify(state));
          } else if (state.pdfKey !== storedKey) {
            if (savedDocs[storedKey] && savedDocs[storedKey].state) {
              const res = normalizeProjectState(savedDocs[storedKey].state);
              state = res.normalized;
              state.pdfKey = storedKey;
            } else {
              state = createFreshPdfState(storedKey, storedPdf.name || "saved.pdf");
            }
          }

          state.pdfName = storedPdf.name || state.pdfName || "saved.pdf";
          $("pdfNameChip").textContent = state.pdfName;
          $("pdfNameChip").title = state.pdfName;
          $("btnPdfText").textContent = "Đổi PDF";
          await renderPdfBase();
          await extractPdfTextAndAutoCalibrate(false);
          updateDarkBtn();
          updateSpenUiFromState();
          updateLabelBtn();
          updateScaleStrip();
          applyViewTransform();
          renderAll();
        }
      }
    } catch (_) { /* Keep fallback grid cleanly */ }

    // Initialize Supabase Cloud Sync if configured on this device
    loadCloudCfg();
    syncCloudModalFields();
    if (isCloudReady() && cloudCfg.autoSync) {
      cloudPullAll({ silent: true, onBoot: true }).catch(() => {});
      startCloudAutoPoll();
    }
  }

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  } catch (err) {
    try { showToast("Lỗi khởi động: " + err.message, 5000); } catch (_) {}
  }
})();
