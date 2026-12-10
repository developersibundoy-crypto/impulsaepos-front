export const PLAN_FEATURES = {
  FACTURACION_ELECTRONICA: "facturacion_electronica",
  TIENDA_EN_LINEA: "tienda_en_linea",
  ANALITICA_AVANZADA: "analitica_avanzada"
};

// Acepta un módulo o alternativas separadas por '|' (basta tener una).
export const hasAccess = (module: string): boolean => {
  if (module.includes("|")) return module.split("|").some((m) => hasAccess(m.trim()));
  const role = localStorage.getItem("adminRole");
  const permisos = localStorage.getItem("adminPermisos");

  if (!permisos || permisos === "" || permisos === "null") {
    if (role === "admin" || role === "superadmin" || role === "dueño") {
      return true;
    }
  }

  if (permisos === "all") return true;

  try {
    const list = JSON.parse(permisos || "[]");
    return list.includes(module);
  } catch (e) {
    return false;
  }
};

/**
 * Verifica si el plan actual de la empresa tiene acceso a una funcionalidad específica.
 * @param feature Funcionalidad a verificar (ej: PLAN_FEATURES.FACTURACION_ELECTRONICA)
 */
export const hasPlanFeature = (feature: string): boolean => {
  const plan = localStorage.getItem("adminPlan") || "basic";
  const role = localStorage.getItem("adminRole");

  // El superadmin siempre tiene acceso a todo para soporte
  if (role === "superadmin") return true;

  const planMapping: Record<string, string[]> = {
    basic: [],
    standard: [],
    pro_facturacion: [PLAN_FEATURES.FACTURACION_ELECTRONICA],
    tienda_online: [PLAN_FEATURES.TIENDA_EN_LINEA],
    tienda_facturacion: [PLAN_FEATURES.TIENDA_EN_LINEA, PLAN_FEATURES.FACTURACION_ELECTRONICA],
    // Planes por ID de periodo y modalidad
    "30": [],
    "180": [],
    "365": [],
    "30_FE": [PLAN_FEATURES.FACTURACION_ELECTRONICA],
    "180_FE": [PLAN_FEATURES.FACTURACION_ELECTRONICA],
    "365_FE": [PLAN_FEATURES.FACTURACION_ELECTRONICA],
    "30_TIENDA": [PLAN_FEATURES.TIENDA_EN_LINEA],
    "180_TIENDA": [PLAN_FEATURES.TIENDA_EN_LINEA],
    "365_TIENDA": [PLAN_FEATURES.TIENDA_EN_LINEA],
    "30_TIENDA_FE": [PLAN_FEATURES.TIENDA_EN_LINEA, PLAN_FEATURES.FACTURACION_ELECTRONICA],
    "180_TIENDA_FE": [PLAN_FEATURES.TIENDA_EN_LINEA, PLAN_FEATURES.FACTURACION_ELECTRONICA],
    "365_TIENDA_FE": [PLAN_FEATURES.TIENDA_EN_LINEA, PLAN_FEATURES.FACTURACION_ELECTRONICA]
  };

  const allowedFeatures = planMapping[plan] || [];
  return allowedFeatures.includes(feature);
};
