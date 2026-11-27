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

  var api = { evaluar: evaluar, tienePalabra: tienePalabra, proyectoDe: proyectoDe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.LogicaMod = api;
})(this);
