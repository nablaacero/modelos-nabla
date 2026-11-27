// =====================================================================
//  CONFIGURACIÓN - Modelos NABLA (extensión de Trimble Connect)
// =====================================================================
window.CONFIG = {
  // Palabras que debe tener el nombre del archivo (como palabra separada: "1253-BA-FAB-..." sí, "PREFABRICADO" no)
  incluir: ["FAB"],
  // Extensiones de modelo que se cargan
  extensiones: [".ifc", ".trb"],
  // Si el nombre del archivo o de alguna de sus carpetas tiene una de estas palabras, se excluye
  excluir: ["WIP", "OBSOLETO", "OBSOLETOS", "SUPERSEDED", "OLD", "BORRADOR"],

  // Número de proyecto al inicio del nombre (ej. "1253MV5-FAB-…" -> 1253) para agrupar con botones
  patronProyecto: "^\\s*(\\d{3,6})",

  // Modelos que se encienden a la vez (más alto = más rápido, pero el visor puede trabarse)
  lote: 4,

  // Grupos del proyecto de Trimble Connect que NO pueden usar la extensión
  gruposBloqueados: []
};
