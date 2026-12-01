import { GUIAS_BUCALES } from "@/features/buenas-practicas/contenido";

export type ObservacionAsistente = {
  evaluable: boolean;
  variacionesColor: number;
  posiblesAusencias: number;
  posiblesApiñamientos: number;
};
export type Especialidad = "general" | "ortodoncia" | "periodoncia";
export type RespuestaAsistente = {
  texto: string;
  guias: string[];
  especialidad: Especialidad | null;
  enlaces: { href: string; etiqueta: string }[];
  alerta: boolean;
  /** Preguntas de seguimiento que la interfaz ofrece como atajos. */
  sugerencias?: string[];
};
const ruta = (href: string, etiqueta: string) => ({ href, etiqueta });
const BASE = "Te acompaño con orientación educativa. No sustituyo a un odontólogo ni puedo confirmar un diagnóstico a partir de una foto.";

/** Triage conservador: variantes habituales sin tildes; compartido por chat y servidor. */
export function esUrgenciaBucal(pregunta: string): boolean {
  const texto = pregunta.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const respiracion = /(?:no (?:puedo|logro|consigo) (?:bien )?(?:respirar|tragar)|(?:me cuesta|dificultad(?:es)? (?:para|al)) .*?(?:respirar|tragar)|(?:falta (?:de |el )?aire|me ahogo|asfixia|no puedo pasar saliva))/.test(texto);
  const hinchazon = /(?:hinch(?:a(?:zon|da|do|miento)?|o)|inflama(?:cion|da|do)?).*?(?:cara|rostro|cuello|mejilla)|(?:cara|rostro|cuello|mejilla).*?(?:hincha|inflama)/.test(texto);
  const hemorragia = /(?:hemorragia|(?:sangra|sangrado|sangre).*?(?:mucho|abundante|sin parar|no para|no se detiene)|(?:no (?:deja|paro) de sangrar))/.test(texto);
  const trauma = /(?:traumatismo|golpe|accidente).*?(?:fuerte|grave|severo)/.test(texto);
  const dolor = /dolor.*?(?:insoportable|inaguantable|muy intenso)/.test(texto);
  const fiebre = /fiebre/.test(texto) && /(?:hincha|inflama|absceso)/.test(texto);
  return respiracion || hinchazon || hemorragia || trauma || dolor || fiebre;
}

export function responderOrientacion(pregunta: string, observacion: ObservacionAsistente | null = null): RespuestaAsistente {
  const texto = pregunta.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().slice(0, 500);
  const gui = (ids: string[]) => ids.filter(id => GUIAS_BUCALES.some(g => g.id === id));
  const urgencia = esUrgenciaBucal(pregunta);
  if (urgencia) return {
    texto: "Lo que describes podría requerir atención urgente. Busca atención médica u odontológica presencial inmediata; si tienes dificultad para respirar o tragar, acude a emergencias. No esperes un resultado de IA.",
    guias: [], especialidad: null, enlaces: [ruta("/directorio", "Ver directorio (no sustituye urgencias)")], alerta: true, sugerencias: [],
  };
  if (observacion && /resultado|foto|analisis|evaluacion|mis dientes|recomiend/.test(texto)) {
    if (!observacion.evaluable) return { texto: "Tu fotografía no fue suficientemente evaluable. Prueba otra toma con luz uniforme, sin filtros y con los dientes visibles. Si tienes síntomas, consulta presencialmente. " + BASE,
      guias: gui(["cepillado", "controles"]), especialidad: "general", enlaces: [ruta("/analisis", "Preparar otra foto"), ruta("/directorio", "Explorar profesionales")], alerta: false,
      sugerencias: ["¿Cómo tomo una buena foto de mis dientes?", "¿Qué luz debo usar?"] };
    const hallazgos = [
      observacion.variacionesColor ? `${observacion.variacionesColor} regiones con diferencias de color` : "",
      observacion.posiblesAusencias ? `${observacion.posiblesAusencias} zonas de posible ausencia` : "",
      observacion.posiblesApiñamientos ? `${observacion.posiblesApiñamientos} zonas de posible apiñamiento` : "",
    ].filter(Boolean).join(", ");
    return { texto: `En la fotografía se señalaron ${hallazgos || "sin zonas destacadas por los modelos"}. Son observaciones orientativas, no dientes diagnosticados. Recomiendo consultar con odontología general para valorar el contexto${observacion.posiblesApiñamientos ? " y preguntar si conviene evaluación de ortodoncia" : ""}. ${BASE}`,
      guias: gui(["cepillado", "hilo", "controles"]), especialidad: observacion.posiblesApiñamientos ? "ortodoncia" : "general",
      enlaces: [ruta("/directorio", "Ver directorio"), ruta("/buenas-practicas", "Revisar guías")], alerta: false,
      sugerencias: ["¿Qué significa apiñamiento?", "¿Qué le pregunto al odontólogo?", "¿Qué precios tienen los odontólogos?"] };
  }
  if (/precio|costo|cuanto|tarifa|odontologo|dentista|profesional|consultorio|cita|limpieza|ortodoncia/.test(texto)) {
    const especialidad = /ortodoncia|bracket|alineacion|chueco/.test(texto) ? "ortodoncia" : "general";
    return { texto: "Puedo mostrar servicios y precios que los profesionales hayan publicado en DentaIA. No son cotizaciones ni disponibilidad en tiempo real: verifica la tarifa y la atención directamente con el profesional. Los perfiles de demostración nunca representan odontólogos reales.",
      guias: gui(["controles"]), especialidad, enlaces: [ruta("/directorio", "Explorar directorio"), ruta("/solicitudes", "Mis solicitudes")], alerta: false,
      sugerencias: ["¿Cada cuánto debo ir a control?", "¿Qué incluye una limpieza dental?"] };
  }
  if (/enc[ií]a|sangra|inflama|hilo|interdental/.test(texto)) return { texto: "Para limpiar entre los dientes: 1) Pasa el hilo con suavidad, sin golpear la encía. 2) Rodéalo alrededor del diente en forma de C y deslízalo por los lados. 3) Repite una vez al día. Si el sangrado persiste, hay dolor o inflamación, consulta a un odontólogo.",
    guias: gui(["encias", "hilo", "cepillado"]), especialidad: "periodoncia", enlaces: [ruta("/buenas-practicas", "Abrir guías")], alerta: false,
    sugerencias: ["¿Es normal que sangren mis encías?", "¿Hilo o cepillo interdental?"] };
  if (/sensib|frio|calor|helad/.test(texto) && !/dolor.*?(?:insoportable|inaguantable)/.test(texto)) return { texto: "La sensibilidad al frío o al calor es frecuente y puede tener varias causas; solo un odontólogo puede confirmar cuál. Mientras tanto:\n1. Usa un cepillo suave y no frotes con fuerza.\n2. Prueba una pasta para dientes sensibles durante algunas semanas.\n3. Reduce bebidas muy ácidas.\nSi la molestia dura más de unos días o aparece al morder, pide una revisión.",
    guias: gui(["cepillado", "controles"]), especialidad: "general", enlaces: [ruta("/panel/odontologos", "Buscar odontólogos")], alerta: false,
    sugerencias: ["¿Qué alimentos son muy ácidos?", "¿Cada cuánto debo ir a control?"] };
  if (/mal aliento|halitosis|aliento/.test(texto)) return { texto: "El mal aliento suele estar relacionado con restos de comida y placa. Prueba esto a diario:\n1. Cepíllate dos veces al día y limpia también la lengua.\n2. Usa hilo dental para retirar restos entre dientes.\n3. Bebe agua con frecuencia.\nSi persiste a pesar de una buena higiene, coméntalo con tu odontólogo.",
    guias: gui(["cepillado", "hilo"]), especialidad: "general", enlaces: [ruta("/buenas-practicas", "Ver guías")], alerta: false,
    sugerencias: ["¿Cómo limpio mi lengua?", "¿Uso enjuague bucal?"] };
  if (/(?:como|consejo|tip|buena|mejor).{0,40}(?:foto|fotografia|toma)|(?:luz|angulo|distancia).{0,30}(?:foto|camara)|que luz/.test(texto)) return { texto: "Para una fotografía útil de tus dientes:\n1. Usa luz natural frente a ti; evita el flash directo y las sombras.\n2. Sonríe mostrando los dientes, con la cámara a la altura de la boca y a unos 20–30 cm.\n3. Limpia el lente y no uses filtros ni zoom digital.\nLa foto solo sirve como apoyo educativo, no reemplaza una revisión.",
    guias: [], especialidad: null, enlaces: [ruta("/analisis", "Preparar fotografía")], alerta: false,
    sugerencias: ["¿Qué hace DentaIA con mi foto?", "Guía de cepillado"] };
  if (/que hace.{0,20}(?:foto|fotografia)|privacidad|mis datos/.test(texto)) return { texto: "Tu fotografía se revisa para ayudarte a preparar una buena toma y mostrar observaciones orientativas. No es un diagnóstico. Denti no recibe tus fotos en el chat: solo conoce un resumen si decides compartir un resultado. Puedes consultar o eliminar tus fotos en Mis fotografías.",
    guias: [], especialidad: null, enlaces: [ruta("/fotografias", "Mis fotografías"), ruta("/privacidad", "Privacidad")], alerta: false,
    sugerencias: ["¿Cómo tomo una buena foto de mis dientes?"] };
  if (/amarill|mancha|color|blanqueam|caries|dolor/.test(texto)) return { texto: "El color amarillo o una mancha no significa necesariamente caries: una foto no permite saber la causa. Para cuidarte hoy: cepíllate dos veces al día con pasta fluorada, limpia entre dientes y evita blanqueamientos sin valoración profesional. Si notas una mancha nueva, dolor o sensibilidad, pide una revisión odontológica.",
    guias: gui(["cepillado", "fluor", "controles"]), especialidad: "general", enlaces: [ruta("/directorio", "Explorar odontólogos")], alerta: false,
    sugerencias: ["¿Qué alimentos manchan los dientes?", "¿El blanqueamiento es seguro?"] };
  if (/rutina|habito|cepill|cuid|consejo|guia|azucar|fluor|preven/.test(texto)) return { texto: "Empieza con tres hábitos sencillos: 1) Cepíllate dos minutos, dos veces al día, con pasta fluorada y cepillo suave. 2) Limpia entre los dientes una vez al día. 3) Reduce bebidas azucaradas y consulta con tu odontólogo cuándo corresponde tu próximo control. ¿Cuál te cuesta más mantener?",
    guias: gui(["cepillado", "hilo", "alimentacion", "fluor", "controles"]), especialidad: null, enlaces: [ruta("/paciente/rutinas", "Abrir mis rutinas"), ruta("/buenas-practicas", "Todas las guías")], alerta: false,
    sugerencias: ["¿Cómo va mi rutina?", "¿Cuánto tiempo debo cepillarme?", "¿Uso enjuague bucal?"] };
  if (/suscrip|premium|plan|pago/.test(texto)) return { texto: "Puedes revisar el plan de tu cuenta, la vigencia y el estado del pago de prueba en DentaIA Premium. Las funciones avanzadas en desarrollo no se habilitan por contratar el plan.",
    guias: [], especialidad: null, enlaces: [ruta("/premium", "Ver mi plan")], alerta: false,
    sugerencias: ["¿Qué incluye Premium?", "¿Cómo cancelo mi plan?"] };
  return { texto: "Dime qué te gustaría resolver y te lo explico aquí mismo. Puedo ayudarte con cepillado, limpieza entre dientes, manchas, rutinas preventivas, resultados que decidas compartir o servicios publicados. Si describes dolor o molestias, te orientaré sobre cuándo buscar una evaluación presencial; no hago diagnósticos.",
    guias: gui(["cepillado", "controles"]), especialidad: null,
    enlaces: [ruta("/analisis", "Preparar fotografía"), ruta("/paciente/rutinas", "Mis rutinas"), ruta("/directorio", "Ver profesionales")], alerta: false,
    sugerencias: ["¿Cómo va mi rutina?", "Guía de cepillado", "¿Por qué tengo dientes amarillos?"] };
}

/** Navegación local: no deriva preguntas generales ni situaciones urgentes. */
export type DestinoDenti = { titulo: string; href: string; tipo: "guia" | "modulo" };
export function detectarDestinoDenti(pregunta: string): DestinoDenti | null {
  if (esUrgenciaBucal(pregunta)) return null;
  const t = pregunta.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const modulo = (titulo: string, href: string): DestinoDenti => ({ titulo, href, tipo: "modulo" });
  const guia = (id: string): DestinoDenti | null => {
    const g = GUIAS_BUCALES.find(item => item.id === id);
    return g ? { titulo: g.titulo, href: `/buenas-practicas?guia=${encodeURIComponent(id)}`, tipo: "guia" } : null;
  };
  // Rutas operativas únicamente cuando la intención de navegar es clara.
  if (/(?:prepar|tom|sub|captur|hacer).{0,35}(?:foto|fotografia)|(?:foto|fotografia).{0,35}(?:analisis|prepar|subir)/.test(t)) return modulo("Preparar fotografía dental", "/analisis");
  if (/(?:ver|consult|revis|abrir|mostrar|donde).{0,35}(?:mis )?(?:resultado|analisis)/.test(t)) return modulo("Mis resultados dentales", "/analisis");
  if (/(?:rutina|habito).{0,35}(?:registr|crear|seguir|llevar|organizar)|(?:registr|crear|seguir|llevar|organizar).{0,35}(?:rutina|habito)|mis rutinas/.test(t)) return modulo("Mis rutinas", "/paciente/rutinas");
  if (/(?:reserv|agend|solicit|pedir|sacar|program).{0,35}(?:cita|turno)|(?:ver|revis|seguir).{0,35}(?:solicitud)/.test(t)) return modulo("Solicitudes de atención", "/solicitudes");
  if (/(?:busc|encontr|ver|consult|explor).{0,35}(?:odontolog|dentista|profesional|consultorio|precio|tarifa)/.test(t)) return modulo("Directorio de odontólogos", "/directorio");
  if (/(?:ver|revis|consult|abrir).{0,35}(?:plan|premium|suscrip|pago)/.test(t)) return modulo("Mi plan Premium", "/premium");
  // Preguntas de técnica o aprendizaje cubiertas exactamente por una guía publicada.
  if (/cepill|cepillo de dientes|lavar(?:me)? los dientes/.test(t)) return guia("cepillado");
  if (/hilo dental|limpieza interdental|limpiar entre (?:los )?dientes/.test(t)) return guia("hilo");
  if (/alimentacion|azucar|gaseosa|bebidas azucaradas/.test(t)) return guia("alimentacion");
  if (/fluor|pasta fluorada|prevenir caries/.test(t)) return guia("fluor");
  if (/(?:cuidar|higiene|limpiar).{0,20}encias|guia de encias/.test(t)) return guia("encias");
  if (/control(?:es)? (?:preventiv|dental|odontologic)|revision(?:es)? odontologic/.test(t)) return guia("controles");
  // "¿Por qué tengo dientes amarillos?" y otras dudas generales se responden en chat.
  return null;
}

/** Atajos iniciales según la sección del portal en la que está el paciente. */
export type AtajoDenti = { texto: string; detalle: string; icono: "rutina" | "foto" | "guia" | "duda" | "precio" | "resultado" };
const ATAJOS_BASE: AtajoDenti[] = [
  { texto: "¿Cómo va mi rutina?", detalle: "Tu progreso de hoy", icono: "rutina" },
  { texto: "Guía de cepillado", detalle: "Técnica paso a paso", icono: "guia" },
  { texto: "Preparar fotografía", detalle: "Consejos para una buena toma", icono: "foto" },
  { texto: "¿Por qué tengo dientes amarillos?", detalle: "Dudas frecuentes", icono: "duda" },
];
const ATAJOS_RUTA: { prefijo: string; atajos: AtajoDenti[] }[] = [
  { prefijo: "/paciente/rutinas", atajos: [
    { texto: "¿Cómo va mi rutina?", detalle: "Lo que llevas registrado hoy", icono: "rutina" },
    { texto: "¿Cuánto tiempo debo cepillarme?", detalle: "Hábito clave", icono: "guia" },
    { texto: "¿Cómo uso el hilo dental?", detalle: "Limpieza entre dientes", icono: "guia" },
    { texto: "Consejos para no olvidar mi rutina", detalle: "Constancia diaria", icono: "duda" },
  ] },
  { prefijo: "/analisis", atajos: [
    { texto: "¿Cómo tomo una buena foto de mis dientes?", detalle: "Luz, ángulo y distancia", icono: "foto" },
    { texto: "¿Qué hace DentaIA con mi foto?", detalle: "Privacidad y alcance", icono: "duda" },
    { texto: "Explícame mis resultados", detalle: "Si ya compartiste uno", icono: "resultado" },
    { texto: "Guía de cepillado", detalle: "Técnica paso a paso", icono: "guia" },
  ] },
  { prefijo: "/resultados", atajos: [
    { texto: "Explícame mis resultados", detalle: "Orientación educativa", icono: "resultado" },
    { texto: "¿Qué le pregunto al odontólogo?", detalle: "Prepara tu consulta", icono: "duda" },
    { texto: "¿Qué precios tienen los odontólogos?", detalle: "Servicios publicados", icono: "precio" },
    { texto: "¿Cómo va mi rutina?", detalle: "Tu progreso de hoy", icono: "rutina" },
  ] },
  { prefijo: "/panel/odontologos", atajos: [
    { texto: "¿Qué precios tienen los odontólogos?", detalle: "Servicios publicados", icono: "precio" },
    { texto: "¿Cada cuánto debo ir a control?", detalle: "Prevención", icono: "duda" },
    { texto: "¿Qué incluye una limpieza dental?", detalle: "Antes de pedir cita", icono: "guia" },
    { texto: "¿Cuándo necesito ortodoncia?", detalle: "Orientación general", icono: "duda" },
  ] },
  { prefijo: "/solicitudes", atajos: [
    { texto: "Ver mis solicitudes", detalle: "Estado de tus pedidos", icono: "rutina" },
    { texto: "¿Qué le pregunto al odontólogo?", detalle: "Prepara tu consulta", icono: "duda" },
    { texto: "¿Qué precios tienen los odontólogos?", detalle: "Servicios publicados", icono: "precio" },
    { texto: "Guía de cepillado", detalle: "Técnica paso a paso", icono: "guia" },
  ] },
  { prefijo: "/buenas-practicas", atajos: [
    { texto: "Guía de cepillado", detalle: "Técnica paso a paso", icono: "guia" },
    { texto: "¿Cómo uso el hilo dental?", detalle: "Limpieza entre dientes", icono: "guia" },
    { texto: "¿Qué alimentos dañan mis dientes?", detalle: "Alimentación", icono: "duda" },
    { texto: "¿Para qué sirve el flúor?", detalle: "Prevención de caries", icono: "duda" },
  ] },
];
export function atajosParaRuta(ruta: string | null | undefined): AtajoDenti[] {
  const actual = ruta ?? "";
  return ATAJOS_RUTA.find(item => actual === item.prefijo || actual.startsWith(`${item.prefijo}/`))?.atajos ?? ATAJOS_BASE;
}

/** Nombre de la sección actual; se comparte con la IA solo como contexto de navegación. */
export const SECCIONES_DENTI: Record<string, string> = {
  "/panel": "Mi panel", "/analisis": "Preparar fotografía", "/fotografias": "Mis fotografías",
  "/resultados": "Mis resultados", "/paciente/rutinas": "Mis rutinas", "/solicitudes": "Mis solicitudes",
  "/buenas-practicas": "Buenas prácticas", "/panel/odontologos": "Odontólogos", "/premium": "Mi plan Premium", "/cuenta": "Mi perfil",
};
export function seccionDenti(ruta: string | null | undefined): string | null {
  if (!ruta) return null;
  const clave = Object.keys(SECCIONES_DENTI).sort((a, b) => b.length - a.length)
    .find(prefijo => ruta === prefijo || ruta.startsWith(`${prefijo}/`));
  return clave ? SECCIONES_DENTI[clave] : null;
}
