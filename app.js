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
    await leerCargados();
    // v1.6: los modelos de la lista que están desmarcados y encendidos se apagan
    var apagados = await apagarDesmarcados();
    if (apagados) await leerCargados();
    var txtOff = apagados ? apagados + (apagados === 1 ? " modelo desmarcado apagado" : " modelos desmarcados apagados") : "";
    if (!ids.length) { pintar(); estado(txtOff ? txtOff + "." : "No hay modelos marcados.", !txtOff); return; }
    var faltan = ids.filter(function (m) { return !enVisor(m); });
    if (!faltan.length) { pintar(); estado((txtOff ? txtOff + ". " : "") + (ids.length === 1 ? "El modelo marcado ya está encendido." : "Los " + ids.length + " modelos marcados ya están encendidos.")); return; }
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
      estado((txtOff ? txtOff + ". " : "") + ok + " de " + seguimiento.items.length + " modelos encendidos en " + mmss((Date.now() - seguimiento.t0) / 1000) +
        (mal.length ? ". Sin confirmar: " + mal.map(function (x) { return x.m.name; }).join(", ") + " (revisa «Diagnóstico»)" : "") + ".", !!mal.length);
      $("btnCargar").disabled = false;
    }
  }

  // apaga en el visor los modelos de la lista (filtro actual) que están desmarcados y encendidos
  async function apagarDesmarcados() {
    var off = visibles().filter(function (m) { var c = $("m_" + m.id); return c && !c.checked && enVisor(m); });
    if (!off.length) return 0;
    var idsOff = off.map(function (m) { var sp = specDe(m); return sp ? sp.id : m.id; });
    try { await API.viewer.toggleModel(idsOff, false); }
    catch (e) {
      for (var k = 0; k < idsOff.length; k++) { try { await API.viewer.toggleModel([idsOff[k]], false); } catch (e2) {} }
    }
    // espera breve a que el visor lo refleje
    for (var t = 0; t < 10; t++) {
      await leerCargados();
      if (!off.some(function (m) { return enVisor(m); })) break;
      await new Promise(function (r) { setTimeout(r, 500); });
    }
    return off.length;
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

  // ------------------------------------------------------------ buscador de ensambles
  // índice por modelo: idx[modelId] = { asm: { marca: [{ id, asm }] }, pza: { marca: [{ id, en }] } }; se lee una vez por modelo encendido
  var idx = {}, nombresMod = {}, indexando = null, modoBus = "asm";
  async function indexarCargados() {
    var objs = await API.viewer.getObjects();
    var vivos = {};
    (objs || []).forEach(function (m) { vivos[m.modelId] = 1; });
    Object.keys(idx).forEach(function (mid) { if (!vivos[mid]) delete idx[mid]; });   // modelos apagados
    var nuevos = (objs || []).filter(function (m) { return !idx[m.modelId]; });
    if (!nuevos.length) return;
    try { (await API.viewer.getModels()).forEach(function (m) { nombresMod[m.id] = m.name; }); } catch (e) {}
    var total = nuevos.reduce(function (s, m) { return s + (m.objects || []).length; }, 0), hechos = 0, t0 = Date.now();
    for (var a = 0; a < nuevos.length; a++) {
      var mid = nuevos[a].modelId, ids = (nuevos[a].objects || []).map(function (o) { return o.id; }), mapa = {}, piezas = {};
      for (var i = 0; i < ids.length; i += 2000) {
        var props = await API.viewer.getObjectProperties(mid, ids.slice(i, i + 2000));
        (props || []).forEach(function (o) {
          var r = L.marcaDeObjeto(o, C.propiedadesMarca || []);
          var esAsm = /ASSEMBLY/i.test(String(o.class || ""));
          if (r) (mapa[r.marca] = mapa[r.marca] || []).push({ id: o.id, asm: esAsm });
          var pz = L.marcaPieza(o, C.propiedadesPieza || []);
          // para la pieza se guarda también la marca de su ensamble (si la pieza la trae), para decir «va en CL8100…»
          if (pz) (piezas[pz.marca] = piezas[pz.marca] || []).push({ id: o.id, en: r && !esAsm ? r.marca : "", orig: pz.orig });
        });
        hechos += Math.min(2000, ids.length - i);
        $("estBuscar").textContent = "Leyendo marcas de " + nuevos.length + " modelo(s) nuevo(s)… " + Math.round(100 * hechos / total) + "% · " +
          Math.round((Date.now() - t0) / 1000) + " s (solo la primera vez)";
      }
      idx[mid] = { asm: mapa, pza: piezas };
    }
  }

  // agrupa coincidencias por marca.
  // Ensamble: una instancia = un objeto ensamble (si la marca solo está en piezas, se cuentan piezas).
  // Pieza: cada objeto pieza; se anota en qué ensambles va.
  function coincidencias(f) {
    var por = {};
    Object.keys(idx).forEach(function (mid) {
      var tabla = idx[mid][modoBus] || {};
      Object.keys(tabla).forEach(function (m) {
        var tipo = f(m); if (!tipo) return;
        var r = por[m] = por[m] || { marca: m, exacta: tipo === 2, items: [] };
        tabla[m].forEach(function (x) { if (x.orig) r.mostrar = r.mostrar || x.orig; r.items.push({ modelId: mid, id: x.id, asm: !!x.asm, en: x.en || "" }); });
      });
    });
    return Object.keys(por).map(function (m) {
      var r = por[m];
      if (modoBus === "asm") {
        var asm = r.items.filter(function (x) { return x.asm; });
        r.objetivo = asm.length ? asm : r.items; r.esAsm = asm.length > 0;
      } else {
        r.objetivo = r.items; r.esAsm = false; r.esPieza = true;
        var en = {}; r.items.forEach(function (x) { if (x.en) en[x.en] = (en[x.en] || 0) + 1; });
        r.en = Object.keys(en).sort(function (a, b) { return a.localeCompare(b, "es", { numeric: true }); }).map(function (k) { return k + (en[k] > 1 ? " (" + en[k] + ")" : ""); });
      }
      r.n = r.objetivo.length;
      r.modelos = Object.keys(r.objetivo.reduce(function (o, x) { o[x.modelId] = 1; return o; }, {}));
      return r;
    }).sort(function (a, b) { return (b.exacta - a.exacta) || a.marca.localeCompare(b.marca, "es", { numeric: true }); });
  }

  var ultimos = [];
  async function buscarEnsamble() {
    var f = L.buscador($("txtBuscar").value);
    if (!f) return;
    if (indexando) return;
    $("btnBuscarEns").disabled = true;
    try {
      indexando = indexarCargados(); await indexando;
      if (!Object.keys(idx).length) { $("estBuscar").textContent = "No hay modelos encendidos. Enciéndelos abajo y vuelve a buscar."; $("resBuscar").innerHTML = ""; return; }
      ultimos = coincidencias(f);
      var aviso = "";
      if (!ultimos.length) {
        // no está en este modo: se prueba en el otro (ensamble <-> pieza) y se cambia solo
        var otro = modoBus === "asm" ? "pza" : "asm", antes = modoBus;
        modoBus = otro; var alt = coincidencias(f);
        if (alt.length) {
          ultimos = alt; marcarModo(otro);
          aviso = "No es " + (antes === "asm" ? "marca de ensamble" : "marca de pieza") + "; se encontró como " + (otro === "pza" ? "pieza" : "ensamble") + ". ";
        } else modoBus = antes;
      }
      if (!ultimos.length) { $("estBuscar").textContent = "No encontré esa marca en los " + Object.keys(idx).length + " modelos encendidos."; $("resBuscar").innerHTML = ""; return; }
      var tot = ultimos.reduce(function (s, r) { return s + r.n; }, 0);
      $("estBuscar").textContent = aviso + ultimos.length + " marcas · " + tot + (modoBus === "pza" ? " piezas" : " ensambles") + ". Clic para seleccionar y acercar.";
      var lst = ultimos.slice(0, C.maxResultados || 60);
      $("barraBus").style.display = ultimos.length > 1 ? "flex" : "none";
      $("btnSelTodas").textContent = "Seleccionar todas (" + ultimos.length + ")";
      $("resBuscar").innerHTML =
        lst.map(function (r, i) {
          var mods = r.modelos.map(function (m) { return nombresMod[m] || m; });
          var enTxt = r.esPieza && r.en.length ? '<span class="en">en ' + esc(r.en.slice(0, 6).join(", ")) + (r.en.length > 6 ? " y " + (r.en.length - 6) + " más" : "") + "</span>" : "";
          return '<div class="res" data-i="' + i + '" title="' + esc(mods.join("\n") + (r.esPieza && r.en.length ? "\nEnsambles: " + r.en.join(", ") : "")) + '"><span><b>' + esc(r.mostrar || r.marca) + "</b>" +
            (r.esAsm || r.esPieza ? "" : ' <span style="color:#9ca3af;font-size:11px">(piezas)</span>') + enTxt + "</span>" +
            '<span class="n">' + (r.esAsm ? "×" + r.n : r.n + (r.n === 1 ? " pieza" : " piezas")) + "<br>" + (mods.length === 1 ? esc(mods[0].replace(/\.(ifc|trb)$/i, "").slice(0, 34)) : mods.length + " modelos") + "</span></div>";
        }).join("") + (ultimos.length > lst.length ? '<div class="ayuda">… y ' + (ultimos.length - lst.length) + " más; escribe más letras para afinar.</div>" : "");
      // v1.7: si escribiste las marcas completas (una o varias separadas por coma) se seleccionan todas de una vez
      var exactas = ultimos.filter(function (r) { return r.exacta; });
      if (exactas.length || ultimos.length === 1) {
        await seleccionarRes(exactas.length ? exactas : [ultimos[0]]);
        if (aviso) $("estBuscar").textContent = aviso + $("estBuscar").textContent;
      }
    } catch (e) { $("estBuscar").textContent = "Error al buscar: " + (e.message || e); }
    finally { indexando = null; $("btnBuscarEns").disabled = false; }
  }

  var ultimaSel = null, aislado = false;
  async function mostrarTodoBus() {
    try { await API.viewer.setObjectState(undefined, { visible: "reset" }); } catch (e) {}
    try { await API.viewer.setObjectState(undefined, { visible: true }); } catch (e) {}
    aislado = false;
  }
  async function seleccionarRes(lista, solo) {
    if (solo === undefined) solo = $("chkSolo").checked;
    ultimaSel = lista;
    var objetivo = [];
    lista.forEach(function (r) { Array.prototype.push.apply(objetivo, r.objetivo); });
    // para los objetos ensamble se agregan sus piezas, así se resalta todo el ensamble (en modo pieza solo la pieza)
    var conHijos = await Promise.all(objetivo.map(async function (x) {
      if (!x.asm) return [x.id];
      try { var h = await API.viewer.getHierarchyChildren(x.modelId, [x.id], 4, true); return [x.id].concat((h || []).map(function (e) { return e.id; })); }
      catch (e) { return [x.id]; }
    }));
    var por = {};
    objetivo.forEach(function (x, i) { (por[x.modelId] = por[x.modelId] || []).push.apply(por[x.modelId], conHijos[i]); });
    var sel = { modelObjectIds: Object.keys(por).map(function (m) { return { modelId: m, objectRuntimeIds: por[m] }; }) };
    if (solo) {
      try { await API.viewer.isolateEntities(sel.modelObjectIds.map(function (g) { return { modelId: g.modelId, entityIds: g.objectRuntimeIds }; })); aislado = true; } catch (e) {}
    } else if (aislado) await mostrarTodoBus();
    await API.viewer.setSelection(sel, "set");
    await API.viewer.setCamera(sel, { animationTime: 500 }).catch(function () {});
    $("estBuscar").textContent = "Seleccionado: " + lista.map(function (r) { return r.mostrar || r.marca; }).slice(0, 8).join(", ") + (lista.length > 8 ? "…" : "") +
      " · " + objetivo.length + (modoBus === "pza" ? " piezas" : " ensambles") + (solo ? " (se muestra solo esto; «Mostrar todo» vuelve a mostrar el modelo)" : "") + ".";
  }

  $("btnBuscarEns").addEventListener("click", buscarEnsamble);
  function marcarModo(m) {
    modoBus = m;
    Array.prototype.forEach.call(document.querySelectorAll("#modoBus button"), function (x) { x.classList.toggle("act", x.dataset.m === m); });
    $("txtBuscar").placeholder = m === "pza" ? "Buscar pieza (ej. w105, a12, PL*)" : "Buscar ensamble (ej. CL9019, VT81*, BC80)";
  }
  $("modoBus").addEventListener("click", function (ev) {
    var b = ev.target.closest("button"); if (!b || b.dataset.m === modoBus || indexando) return;
    marcarModo(b.dataset.m);
    $("resBuscar").innerHTML = ""; $("estBuscar").textContent = "";
    if ($("txtBuscar").value.trim()) buscarEnsamble();
  });
  $("txtBuscar").addEventListener("keydown", function (e) { if (e.key === "Enter") buscarEnsamble(); });
  $("resBuscar").addEventListener("click", function (ev) {
    var d = ev.target.closest(".res"); if (!d) return;
    seleccionarRes([ultimos[+d.dataset.i]]).catch(errSel);
  });
  function errSel(e) { $("estBuscar").textContent = "No se pudo seleccionar: " + (e.message || e); }
  $("btnSelTodas").addEventListener("click", function () { if (ultimos.length) seleccionarRes(ultimos).catch(errSel); });
  $("btnSoloTodas").addEventListener("click", function () { if (ultimos.length) seleccionarRes(ultimos, true).catch(errSel); });
  $("btnTodoBus").addEventListener("click", async function () {
    await mostrarTodoBus();
    $("estBuscar").textContent = "Se muestra todo el modelo" + (ultimaSel ? " (la selección se mantiene)" : "") + ".";
  });
  // marcar / desmarcar «Mostrar solo lo encontrado» se aplica de inmediato a la última selección
  $("chkSolo").addEventListener("change", function () { if (ultimaSel) seleccionarRes(ultimaSel).catch(errSel); });

  conectar();
})();
