/* Modelos NABLA - busca en todo el proyecto los modelos .ifc/.trb con FAB en el nombre y los enciende en el visor */
(function () {
  "use strict";
  var C = window.CONFIG, L = window.LogicaMod;
  var API = null, pid = "", tokTC = null, esperaTok = null, baseTC = null;
  var modelos = [], excluidos = [], cargados = {}, filtroProy = {};
  var $ = function (id) { return document.getElementById(id); };

  function estado(t, err) { var e = $("estado"); e.textContent = t || ""; e.className = err ? "error" : ""; }
  function esc(t) { return String(t === undefined || t === null ? "" : t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function leerLocal(k) { try { return localStorage.getItem("modnabla:" + k); } catch (e) { return null; } }
  function guardarLocal(k, v) { try { localStorage.setItem("modnabla:" + k, v); } catch (e) {} }
  function mb(b) { return b ? (b / 1048576).toLocaleString("es-GT", { maximumFractionDigits: 1 }) + " MB" : ""; }
  function fecha(x) { var t = Date.parse(x.modifiedOn || x.modified || x.createdOn || ""); return t ? new Date(t).toLocaleDateString("es-GT", { day: "2-digit", month: "2-digit", year: "2-digit" }) : ""; }
  function desmarcados() { try { return JSON.parse(leerLocal("desmarcados:" + pid) || "{}"); } catch (e) { return {}; } }
  function vistos() { try { return JSON.parse(leerLocal("vistos:" + pid) || "null"); } catch (e) { return null; } }

  $("regla").innerHTML = "Busca en <b>todo el proyecto</b> (subcarpetas incluidas) los archivos <b>" + C.extensiones.join(" / ") +
    "</b> con <b>" + C.incluir.join(" o ") + "</b> en el nombre.<br>Excluye los que tengan en el nombre: " + esc((C.excluirNombre || []).join(", ")) +
    "<br>y los que estén en carpetas: " + esc((C.excluirCarpeta || []).join(", ")) + ".";

  // ------------------------------------------------------------ conexión
  async function conectar() {
    try {
      API = await TrimbleConnectWorkspace.connect(window.parent, function (ev, d) {
        if (ev === "extension.accessToken") {
          var t = d && d.data !== undefined ? d.data : d;
          if (t && t !== "pending" && t !== "denied") { tokTC = t; if (esperaTok) { esperaTok(t); esperaTok = null; } }
        }
        eventos.push(new Date().toLocaleTimeString("es-GT") + " " + ev + (d && d.data !== undefined && typeof d.data !== "string" ? " " + JSON.stringify(d.data).slice(0, 120) : ""));
        if (eventos.length > 50) eventos.shift();
        if (ev === "viewer.onModelStateChanged" && !seguimiento) { leerCargados().then(pintar).catch(function () {}); }
      }, 30000);
      var p = await API.project.getProject();
      pid = p && p.id || "";
      estado("Listo. Presiona «Buscar modelos».");
      // si ya se buscó antes en este proyecto, se muestra la última lista mientras tanto
      try {
        var prev = JSON.parse(leerLocal("lista:" + pid) || "null");
        if (prev && prev.modelos) { modelos = prev.modelos; excluidos = prev.excluidos || []; await leerCargados(); pintar();
          estado("Lista de la última búsqueda (" + new Date(prev.fecha).toLocaleString("es-GT") + "). Presiona «Buscar modelos» para actualizarla."); }
      } catch (e) {}
    } catch (e) { estado("No se pudo conectar con Trimble Connect. Abre esta página desde el visor 3D.", true); }
  }

  async function tokenTC() {
    if (tokTC) return tokTC;
    var t = await API.extension.requestPermission("accesstoken");
    if (t && t !== "pending" && t !== "denied") { tokTC = t; return t; }
    if (t === "denied") throw new Error("Trimble Connect no dio permiso a la extensión.");
    estado("Acepta el permiso que muestra Trimble Connect…");
    return await new Promise(function (ok, mal) { esperaTok = ok; setTimeout(function () { mal(new Error("Acepta el permiso de Trimble Connect y vuelve a intentar.")); }, 90000); });
  }
  async function tc(ruta) {
    var tk = await tokenTC();
    var r = await fetch(baseTC + ruta, { headers: { Authorization: "Bearer " + tk } });
    if (r.status === 401) { tokTC = null; throw new Error("La sesión de Trimble Connect venció; vuelve a intentar."); }
    if (!r.ok) throw new Error("Trimble Connect respondió " + r.status + " en " + ruta);
    return r.json();
  }
  async function asegurarBase() {
    if (baseTC) return;
    var tk = await tokenTC();
    var bases = ["https://app.connect.trimble.com", "https://app21.connect.trimble.com", "https://app22.connect.trimble.com",
                 "https://app31.connect.trimble.com", "https://app32.connect.trimble.com"];
    for (var b = 0; b < bases.length && !baseTC; b++) {
      try { var r = await fetch(bases[b] + "/tc/api/2.0/projects/" + pid, { headers: { Authorization: "Bearer " + tk } }); if (r.ok) baseTC = bases[b] + "/tc/api/2.0"; } catch (e) {}
    }
    if (!baseTC) throw new Error("No pude abrir el proyecto con la API de Trimble Connect.");
  }

  // ------------------------------------------------------------ búsqueda en todas las carpetas
  async function buscar() {
    $("btnBuscar").disabled = true;
    try {
      await asegurarBase();
      var info = await tc("/projects/" + pid);
      var pendientes = [{ id: info.rootId, ruta: [] }], nCarp = 0, encontrados = [], fuera = [];
      while (pendientes.length) {
        var lote = pendientes.splice(0, 6);   // 6 carpetas a la vez
        var res = await Promise.all(lote.map(function (c) { return tc("/folders/" + c.id + "/items").catch(function () { return []; }); }));
        lote.forEach(function (c, i) {
          (res[i] || []).forEach(function (x) {
            var tipo = String(x.type || "").toUpperCase();
            if (tipo === "FOLDER") pendientes.push({ id: x.id, ruta: c.ruta.concat(x.name) });
            else if (tipo === "FILE") {
              var ev = L.evaluar({ name: x.name, ruta: c.ruta }, C);
              var item = { id: x.id, versionId: x.versionId, name: x.name, ruta: c.ruta.join(" / ") || "(raíz)", size: x.size || 0, fecha: fecha(x),
                           t: Date.parse(x.modifiedOn || x.createdOn || "") || 0, proy: L.proyectoDe(x.name, C.patronProyecto) };
              if (ev.ok) encontrados.push(item);
              else if (!/^extensi|^sin /.test(ev.motivo)) { item.motivo = ev.motivo; fuera.push(item); }
            }
          });
        });
        nCarp += lote.length;
        estado("Buscando… " + nCarp + " carpetas revisadas · " + encontrados.length + " modelos encontrados");
      }
      var antes = vistos();
      encontrados.forEach(function (m) { m.nuevo = !!antes && antes.indexOf(m.id) < 0; });
      encontrados.sort(function (a, b) { return a.ruta < b.ruta ? -1 : a.ruta > b.ruta ? 1 : (a.name < b.name ? -1 : 1); });
      modelos = encontrados; excluidos = fuera;
      guardarLocal("vistos:" + pid, JSON.stringify(encontrados.map(function (m) { return m.id; })));
      guardarLocal("lista:" + pid, JSON.stringify({ fecha: Date.now(), modelos: modelos, excluidos: excluidos }));
      await leerCargados();
      pintar();
      var nuevos = modelos.filter(function (m) { return m.nuevo; }).length;
      estado(modelos.length + " modelos de fabricación en " + nCarp + " carpetas" + (nuevos ? " · " + nuevos + " nuevos" : "") +
        (!modelos.length && excluidos.length ? ". Todos quedaron excluidos: revisa la lista de excluidos y config.js." : "."), !modelos.length);
    } catch (e) { estado(e.message || String(e), true); }
    finally { $("btnBuscar").disabled = false; }
  }

  // modelos del visor: specs = todos los que conoce el visor (con su estado); cargados = los encendidos
  var specs = [], eventos = [];
  function estaCargado(st) { return !st || /^loaded$/i.test(String(st)); }
  async function leerCargados() {
    cargados = {};
    try { specs = (await API.viewer.getModels()) || []; } catch (e) { specs = []; }
    var l = [];
    try { l = (await API.viewer.getModels("loaded")) || []; } catch (e) {}
    l.concat(specs.filter(function (m) { return /^loaded$/i.test(String(m.state || "")); })).forEach(function (m) {
      if (estaCargado(m.state)) { cargados[m.id] = 1; if (m.versionId) cargados[m.versionId] = 1; if (m.name) cargados["n:" + m.name] = 1; }
    });
  }
  function enVisor(m) { return !!(cargados[m.id] || cargados[m.versionId] || cargados["n:" + m.name]); }
  // el id que entiende el visor para un archivo encontrado en las carpetas
  function specDe(m) {
    return specs.filter(function (x) { return x.id === m.id || (m.versionId && x.versionId === m.versionId); })[0] ||
           specs.filter(function (x) { return x.name === m.name; })[0] || null;
  }

  // ------------------------------------------------------------ lista
  function visibles() { var hay = Object.keys(filtroProy).some(function (k) { return filtroProy[k]; }); return modelos.filter(function (m) { return !hay || filtroProy[m.proy]; }); }

  function pintar() {
    $("secLista").style.display = modelos.length || excluidos.length ? "" : "none";
    var cuenta = {}; modelos.forEach(function (m) { cuenta[m.proy] = (cuenta[m.proy] || 0) + 1; });
    $("chips").innerHTML = Object.keys(cuenta).sort().map(function (p) {
      return '<button class="chip' + (filtroProy[p] ? " act" : "") + '" data-p="' + esc(p) + '">' + esc(p) + "<span>" + cuenta[p] + "</span></button>";
    }).join("");
    var des = desmarcados(), html = "", carpAnt = null;
    visibles().forEach(function (m) {
      if (m.ruta !== carpAnt) {
        carpAnt = m.ruta;
        html += '<div class="carpeta"><input type="checkbox" data-carp="' + esc(m.ruta) + '" title="Marcar / desmarcar la carpeta"> 📁 ' + esc(m.ruta) + "</div>";
      }
      var on = enVisor(m);
      html += '<div class="mod"><input type="checkbox" id="m_' + esc(m.id) + '" data-id="' + esc(m.id) + '"' + (des[m.id] ? "" : " checked") + '>' +
        '<label for="m_' + esc(m.id) + '">' + esc(m.name) + "</label>" +
        (m.nuevo ? '<span class="pill nuevo">nuevo</span>' : "") + (on ? '<span class="pill on">encendido</span>' : "") +
        '<span class="info">' + mb(m.size) + "<br>" + esc(m.fecha) + "</span></div>";
    });
    $("lista").innerHTML = html || '<div class="ayuda">No hay modelos con este filtro.</div>';
    actualizarCarpetas();
    $("sumExcl").textContent = "Archivos con " + C.incluir.join("/") + " que se excluyeron (" + excluidos.length + ")";
    $("excluidos").innerHTML = excluidos.map(function (m) { return '<div class="excl">' + esc(m.name) + " — <i>" + esc(m.motivo) + "</i> · " + esc(m.ruta) + "</div>"; }).join("") ||
      '<div class="excl">Ninguno.</div>';
  }
  function actualizarCarpetas() {
    Array.prototype.forEach.call(document.querySelectorAll("input[data-carp]"), function (c) {
      var hijos = visibles().filter(function (m) { return m.ruta === c.dataset.carp; }).map(function (m) { return $("m_" + m.id); }).filter(Boolean);
      var n = hijos.filter(function (h) { return h.checked; }).length;
      c.checked = n === hijos.length; c.indeterminate = n > 0 && n < hijos.length;
    });
  }
  function recordar(id, marcado) { var d = desmarcados(); if (marcado) delete d[id]; else d[id] = 1; guardarLocal("desmarcados:" + pid, JSON.stringify(d)); }

  // ------------------------------------------------------------ encender / apagar
  // ------------------------------------------------------------ progreso de carga
  var seguimiento = null;
  function mmss(seg) { seg = Math.round(seg); return Math.floor(seg / 60) + ":" + ("0" + seg % 60).slice(-2); }
  function pintarProgreso() {
    var p = seguimiento, caja = $("progreso");
    if (!p) { caja.style.display = "none"; return; }
    caja.style.display = "";
    var listos = p.items.filter(function (x) { return x.est === "listo"; }).length, ahora = Date.now();
    var mbTot = p.items.reduce(function (s, x) { return s + (x.m.size || 0); }, 0), mbListo = p.items.filter(function (x) { return x.est === "listo"; }).reduce(function (s, x) { return s + (x.m.size || 0); }, 0);
    $("progTit").textContent = (p.fin ? "Terminado" : "Encendiendo modelos") + " · " + listos + " de " + p.items.length + " · " + mmss((ahora - p.t0) / 1000);
    $("progBarra").style.width = (mbTot ? 100 * mbListo / mbTot : 100 * listos / p.items.length).toFixed(0) + "%";
    $("progBarra").className = p.fin ? "" : "anim";
    $("progLista").innerHTML = p.items.map(function (x) {
      var t = x.t1 ? mmss((x.t1 - x.t0) / 1000) : x.t0 ? mmss((ahora - x.t0) / 1000) : "";
      var txt = { espera: "en espera", cargando: "cargando…", listo: "listo", error: "no cargó", lento: "sigue cargando…" }[x.est];
      return '<div class="prow ' + x.est + '"><span class="pn">' + esc(x.m.name) + '</span><span class="pe">' + txt + '</span><span class="pt">' + t + "</span></div>";
    }).join("");
  }

  async function encender() {
    var ids = visibles().filter(function (m) { var c = $("m_" + m.id); return c && c.checked; });
    if (!ids.length) { estado("No hay modelos marcados.", true); return; }
    await leerCargados();
    var faltan = ids.filter(function (m) { return !enVisor(m); });
    if (!faltan.length) { estado("Los " + ids.length + " modelos marcados ya están encendidos."); return; }
    $("btnCargar").disabled = true;
    seguimiento = { t0: Date.now(), items: faltan.map(function (m) { return { m: m, est: "espera" }; }) };
    var reloj = setInterval(pintarProgreso, 1000);
    pintarProgreso();
    estado("");
    try {
      for (var i = 0; i < seguimiento.items.length; i += C.lote) {
        var lote = seguimiento.items.slice(i, i + C.lote), ultimo = i + C.lote >= seguimiento.items.length;
        lote.forEach(function (x) { x.est = "cargando"; x.t0 = Date.now(); var sp = specDe(x.m); x.idVisor = sp ? sp.id : x.m.id; x.verVisor = sp && sp.versionId || x.m.versionId; });
        pintarProgreso();
        try { await API.viewer.toggleModel(lote.map(function (x) { return x.idVisor; }), true, ultimo); }
        catch (e) {
          for (var k = 0; k < lote.length; k++) {
            try { await API.viewer.toggleModelVersion({ modelId: lote[k].idVisor, versionId: lote[k].verVisor }, true, ultimo); }
            catch (e2) { lote[k].est = "error"; lote[k].t1 = Date.now(); lote[k].motivo = e2 && e2.message || String(e2); }
          }
        }
        await esperarLote(lote);
      }
    } finally {
      clearInterval(reloj);
      seguimiento.fin = true; pintarProgreso();
      await leerCargados(); pintar();
      var ok = seguimiento.items.filter(function (x) { return x.est === "listo"; }).length;
      var mal = seguimiento.items.filter(function (x) { return x.est !== "listo"; });
      estado(ok + " de " + seguimiento.items.length + " modelos encendidos en " + mmss((Date.now() - seguimiento.t0) / 1000) +
        (mal.length ? ". Sin confirmar: " + mal.map(function (x) { return x.m.name; }).join(", ") + " (revisa «Diagnóstico»)" : "") + ".", !!mal.length);
      $("btnCargar").disabled = false;
    }
  }

  // revisa cada 2 s si los modelos del lote ya aparecen como cargados en el visor
  async function esperarLote(lote) {
    var limite = Date.now() + (C.esperaMaxSeg || 600) * 1000;
    while (Date.now() < limite) {
      var pend = lote.filter(function (x) { return x.est === "cargando" || x.est === "lento"; });
      if (!pend.length) return;
      await new Promise(function (r) { setTimeout(r, 2000); });
      await leerCargados();
      pend.forEach(function (x) {
        if (cargados[x.idVisor] || enVisor(x.m)) { x.est = "listo"; x.t1 = Date.now(); }
        else if (Date.now() - x.t0 > 120000) x.est = "lento";
      });
      pintarProgreso();
    }
    lote.forEach(function (x) { if (x.est !== "listo" && x.est !== "error") { x.est = "error"; x.t1 = Date.now(); x.motivo = "el visor no lo reportó cargado en " + (C.esperaMaxSeg || 600) + " s"; } });
  }

  // ------------------------------------------------------------ diagnóstico
  async function diagnostico() {
    await leerCargados();
    var txt = "Modelos que conoce el visor (getModels): " + specs.length + "\n" +
      specs.slice(0, 60).map(function (m) { return "  " + (m.state || "?") + " · " + m.name + " · id " + m.id + (m.versionId ? " · ver " + m.versionId : ""); }).join("\n") +
      "\n\nModelos encontrados en carpetas:\n" +
      modelos.map(function (m) { var sp = specDe(m); return "  " + m.name + " · archivo " + m.id + " · ver " + (m.versionId || "-") + " → visor: " + (sp ? sp.id + " (" + (sp.state || "?") + ")" : "NO lo conoce"); }).join("\n");
    if (seguimiento) txt += "\n\nÚltima carga:\n" + seguimiento.items.map(function (x) { return "  " + x.m.name + " · " + x.est + " · id usado " + x.idVisor + (x.motivo ? " · " + x.motivo : ""); }).join("\n");
    txt += "\n\nEventos recientes del visor:\n  " + (eventos.slice(-15).join("\n  ") || "(ninguno)");
    $("diag").textContent = txt;
  }

  async function apagarTodos() {
    try {
      var l = await API.viewer.getModels("loaded");
      var ids = (l || []).filter(function (m) { return !m.state || m.state === "loaded"; }).map(function (m) { return m.id; });
      if (!ids.length) { estado("No hay modelos encendidos."); return; }
      await API.viewer.toggleModel(ids, false);
      await leerCargados(); pintar();
      estado(ids.length + " modelos apagados.");
    } catch (e) { estado("No se pudieron apagar: " + (e.message || e), true); }
  }

  // ------------------------------------------------------------ eventos
  $("btnBuscar").addEventListener("click", buscar);
  $("btnCargar").addEventListener("click", encender);
  $("btnDescargar").addEventListener("click", apagarTodos);
  $("btnDiag").addEventListener("click", diagnostico);
  $("chips").addEventListener("click", function (ev) {
    var b = ev.target.closest("button.chip"); if (!b) return;
    filtroProy[b.dataset.p] = !filtroProy[b.dataset.p]; pintar();
  });
  $("lista").addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.dataset.id) { recordar(t.dataset.id, t.checked); actualizarCarpetas(); }
    if (t.dataset.carp !== undefined) {
      visibles().filter(function (m) { return m.ruta === t.dataset.carp; }).forEach(function (m) { var c = $("m_" + m.id); if (c) { c.checked = t.checked; recordar(m.id, t.checked); } });
      actualizarCarpetas();
    }
  });
  $("btnMarcar").addEventListener("click", function () { visibles().forEach(function (m) { var c = $("m_" + m.id); if (c) { c.checked = true; recordar(m.id, true); } }); actualizarCarpetas(); });
  $("btnNinguno").addEventListener("click", function () { visibles().forEach(function (m) { var c = $("m_" + m.id); if (c) { c.checked = false; recordar(m.id, false); } }); actualizarCarpetas(); });

  conectar();
})();
