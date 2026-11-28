// =====================================================================
//  CONFIGURACIÓN - Modelos NABLA (extensión de Trimble Connect)
// =====================================================================
window.CONFIG = {
  // Palabras que debe tener el nombre del archivo (como palabra separada: "1253-BA-FAB-..." sí, "PREFABRICADO" no)
  incluir: ["FAB"],
  // Extensiones de modelo que se cargan
  extensiones: [".ifc", ".trb"],
  // Se excluye si el NOMBRE DEL ARCHIVO tiene una de estas palabras
  excluirNombre: ["WIP", "OBSOLETO", "OBSOLETOS", "SUPERSEDED", "OLD", "BORRADOR"],
  // Se excluye si está dentro de una CARPETA cuyo nombre tenga una de estas palabras
  // (la carpeta 5.1.1-WIP NO se excluye: ahí están los modelos vigentes)
  excluirCarpeta: ["ARCHIVADO", "OBSOLETO", "OBSOLETOS", "SUPERSEDED", "Revisiones Nabla"],

  // Número de proyecto al inicio del nombre (ej. "1253MV5-FAB-…" -> 1253) para agrupar con botones
  patronProyecto: "^\\s*(\\d{3,6})",

  // Modelos que se encienden a la vez (más alto = más rápido, pero el visor puede trabarse)
  lote: 4,
  // Tiempo máximo de espera por lote antes de marcar un modelo como «no cargó» (segundos)
  esperaMaxSeg: 600,

  // --- Buscador de ensambles: dónde está la marca del ensamble (se prueban en este orden) ---
  // "Product.Name" solo se usa en objetos ensamble (en las piezas es BEAM, PLATE…)
  propiedadesMarca: [
    "Product.Name",
    "AISC_EM 11_Pset_Piece Identification.Piece Mark",
    "Tekla Assembly.Assembly/Cast unit Mark",
    "Tekla Assembly.ASSEMBLY_POS",
    "Nabla Aceros.MainPartMark"
  ],
  // Dónde está la marca de la PIEZA (single part); solo en objetos que no son ensamble
  // "Product.Name" de una pieza solo cuenta si tiene número (w105 sí; BEAM / PLATE no)
  propiedadesPieza: [
    "Nabla Aceros.SinglePartMark",
    "Product.Name",
    "AISC_EM 11_Pset_Piece Identification.Piece Mark",
    "Tekla Common.Part mark",
    "Tekla Common.Part position"
  ],
  maxResultados: 60,

  // Grupos del proyecto de Trimble Connect que NO pueden usar la extensión
  gruposBloqueados: []
};
