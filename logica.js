// Modelos NABLA - reglas para decidir qué archivos son modelos de fabricación (sin Trimble Connect, para probar aparte)
(function (raiz) {
  "use strict";

  function sinTildes(t) { return String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase(); }
  function escRe(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  // palabra separada: antes y después no puede haber letra (sí números, guiones, espacios, puntos…)
  function tienePalabra(texto, palabra) {
    return new RegExp("(^|[^A-Z])" + escRe(sinTildes(palabra)) + "([^A-Z]|$)").test(sinTildes(texto));
  }

  // archivo: { name, ruta: ["5_FAB", "MODELOS", …] }
  function evaluar(archivo, C) {
    var nombre = String(archivo.name || "");
    var ext = (nombre.match(/\.[^.]+$/) || [""])[0].toLowerCase();
    if ((C.extensiones || []).map(function (e) { return e.toLowerCase(); }).indexOf(ext) < 0) return { ok: false, motivo: "extensión" };
    var base = nombre.slice(0, nombre.length - ext.length);
    if (!(C.incluir || []).some(function (p) { return tienePalabra(base, p); })) return { ok: false, motivo: "sin " + (C.incluir || []).join("/") };
    var exN = C.excluirNombre || C.excluir || [], exC = C.excluirCarpeta || C.excluir || [];
    var ex = exN.filter(function (p) { return tienePalabra(base, p); })[0];
    if (ex) return { ok: false, motivo: "nombre con " + ex };
    var carp = (archivo.ruta || []).filter(function (c) { return exC.some(function (p) { return tienePalabra(c, p); }); })[0];
    if (carp) return { ok: false, motivo: "carpeta " + carp };
    return { ok: true };
  }

  function proyectoDe(nombre, patron) {
    var m = String(nombre || "").match(new RegExp(patron || "^\\s*(\\d{3,6})"));
    return m ? m[1] : "otros";
  }

  // marca de ensamble de un objeto de Trimble Connect según la lista de propiedades candidatas
  function marcaDeObjeto(obj, candidatos) {
    var esAsm = /ASSEMBLY/i.test(String(obj.class || ""));
    for (var c = 0; c < candidatos.length; c++) {
      var cand = candidatos[c], p = cand.lastIndexOf(".");
      var set = cand.slice(0, p), prop = cand.slice(p + 1);
      if (set === "Product") {
        if (!esAsm) continue;
        var pv = obj.product && obj.product[prop.charAt(0).toLowerCase() + prop.slice(1)];
        if (pv && /[A-Za-z]/.test(String(pv))) return { marca: String(pv).trim().toUpperCase(), fuente: cand };
        continue;
      }
      var sets = obj.properties || [];
      for (var s = 0; s < sets.length; s++) {
        if (String(sets[s].name || "").toLowerCase() !== set.toLowerCase()) continue;
        var ps = sets[s].properties || [];
        for (var k = 0; k < ps.length; k++) {
          var v = ps[k].value;
          if (String(ps[k].name || "").toLowerCase() === prop.toLowerCase() && v !== null && v !== undefined && /[A-Za-z]/.test(String(v)))
            return { marca: String(v).replace(/\(\?\)/g, "").trim().toUpperCase(), fuente: cand };
        }
      }
    }
    return null;
  }

  // marca de PIEZA (single part) de un objeto que no es ensamble
  function marcaPieza(obj, candidatos) {
    if (/ASSEMBLY/i.test(String(obj.class || ""))) return null;
    for (var c = 0; c < candidatos.length; c++) {
      var cand = candidatos[c], p = cand.lastIndexOf(".");
      var set = cand.slice(0, p), prop = cand.slice(p + 1), v = null;
      if (set === "Product") v = obj.product && obj.product[prop.charAt(0).toLowerCase() + prop.slice(1)];
      else {
        var sets = obj.properties || [];
        for (var s = 0; s < sets.length && v === null; s++) {
          if (String(sets[s].name || "").toLowerCase() !== set.toLowerCase()) continue;
          (sets[s].properties || []).forEach(function (q) { if (v === null && String(q.name || "").toLowerCase() === prop.toLowerCase()) v = q.value; });
        }
      }
      if (v !== null && v !== undefined && /[A-Za-z]/.test(String(v)) && /\d/.test(String(v))) return { marca: String(v).trim().toUpperCase(), orig: String(v).trim(), fuente: cand };
    }
    return null;
  }

  // texto de búsqueda -> función que dice si una marca coincide ("CL91" = contiene; "CL9019" exacta primero; * comodín; varias con coma)
  function buscador(texto) {
    var partes = String(texto || "").toUpperCase().split(/[,;]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!partes.length) return null;
    var res = partes.map(function (p) {
      if (p.indexOf("*") >= 0) return { re: new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), exacta: false };
      return { txt: p };
    });
    return function (m) {
      for (var i = 0; i < res.length; i++) {
        if (res[i].re ? res[i].re.test(m) : m.indexOf(res[i].txt) >= 0) return res[i].re ? 1 : (m === res[i].txt ? 2 : 1);
      }
      return 0;
    };
  }

  var api = { marcaPieza: marcaPieza, marcaDeObjeto: marcaDeObjeto, buscador: buscador, evaluar: evaluar, tienePalabra: tienePalabra, proyectoDe: proyectoDe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.LogicaMod = api;
})(this);
