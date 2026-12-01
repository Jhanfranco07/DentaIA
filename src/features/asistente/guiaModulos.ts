/**
 * Conocimiento local de Denti sobre cada módulo del portal del paciente y
 * lectura de órdenes habladas o escritas ("llévame a…", "explícame esta página").
 * No usa IA ni datos personales: todo es contenido fijo y verificable.
 */

export type GuiaModulo = {
  href: string;
  titulo: string;
  /** Una o dos frases que Denti dice al entrar al módulo. */
  resumen: string;
  /** Pasos concretos, en el orden en que aparecen en la pantalla. */
  pasos: string[];
  consejo: string;
  sugerencias: string[];
};

export const GUIAS_MODULO: GuiaModulo[] = [
  {
    href: "/panel", titulo: "Mi panel",
    resumen: "Es tu inicio: aquí ves de un vistazo tu rutina de hoy, tus accesos rápidos y tus últimas solicitudes.",
    pasos: [
      "Revisa el resumen de arriba para saber cómo vas hoy.",
      "Usa las acciones rápidas para ir directo a preparar una foto, tus rutinas o tus solicitudes.",
      "Más abajo verás tus tres solicitudes más recientes y su estado.",
    ],
    consejo: "Si no sabes por dónde empezar, dime «llévame a mis rutinas» y registramos juntos lo de hoy.",
    sugerencias: ["¿Cómo va mi rutina?", "Llévame a preparar fotografía", "¿Qué puedo decirte?"],
  },
  {
    href: "/analisis", titulo: "Preparar fotografía",
    resumen: "Aquí preparas una foto de tu sonrisa para recibir una orientación visual. No es un diagnóstico.",
    pasos: [
      "Revisa la lista de requisitos: luz frontal, sin filtros, dientes visibles y cámara estable.",
      "Mira el simulador para ver cómo debe verse la foto y qué errores evitar, como sombras o fotos borrosas.",
      "Pulsa comenzar, elige una imagen o toma la foto con la cámara.",
      "Al final verás observaciones orientativas que puedes compartir conmigo o con tu odontólogo.",
    ],
    consejo: "Ponte frente a una ventana con luz natural y sonríe mostrando los dientes de arriba y de abajo.",
    sugerencias: ["¿Cómo tomo una buena foto de mis dientes?", "¿Qué hace DentaIA con mi foto?"],
  },
  {
    href: "/fotografias", titulo: "Mis fotografías",
    resumen: "Es tu galería privada: guardas imágenes de prueba solo si das tu permiso, y puedes retirarlo cuando quieras.",
    pasos: [
      "Primero acepta el permiso de almacenamiento; sin él no se guarda nada.",
      "Lee los consejos para preparar una imagen clara.",
      "Elige una foto o tómala con la cámara, revísala y pulsa «Subir fotografía».",
      "En la galería de la derecha puedes verla, prepararla para análisis o eliminarla.",
    ],
    consejo: "Usa solo imágenes de prueba en esta demostración, nunca fotos de otras personas.",
    sugerencias: ["¿Qué hace DentaIA con mi foto?", "Llévame a preparar fotografía"],
  },
  {
    href: "/resultados", titulo: "Mis resultados",
    resumen: "Aquí consultas tus evaluaciones guardadas y decides cuáles compartes con tu odontólogo.",
    pasos: [
      "Revisa el historial: cada evaluación aparece con su fecha.",
      "Compara dos fechas para ver diferencias entre tomas.",
      "Comparte una evaluación con tu odontólogo, o retírala cuando quieras.",
    ],
    consejo: "Para comparar bien, toma las fotos con la misma luz y a la misma distancia.",
    sugerencias: ["Explícame mis resultados", "¿Qué le pregunto al odontólogo?"],
  },
  {
    href: "/paciente/rutinas", titulo: "Mis rutinas",
    resumen: "Aquí registras tus hábitos del día: mañana, durante el día y noche. El reloj de arriba muestra cuánto llevas.",
    pasos: [
      "Mira la tarjeta «Siguiente paso»: te dice qué actividad te toca.",
      "Marca cada actividad solo después de hacerla; se guarda al instante.",
      "En el calendario de la derecha puedes revisar días anteriores.",
      "Abajo configuras a qué hora quieres que yo te recuerde tus actividades.",
    ],
    consejo: "Pregúntame «¿cómo va mi rutina?» y te digo cuánto te falta hoy.",
    sugerencias: ["¿Cómo va mi rutina?", "¿Cuánto tiempo debo cepillarme?", "¿Cómo uso el hilo dental?"],
  },
  {
    href: "/solicitudes", titulo: "Mis solicitudes",
    resumen: "Aquí pides una cita a un odontólogo y sigues el estado de tus solicitudes.",
    pasos: [
      "A la derecha está el formulario: elige el profesional, una fecha y, si quieres, una hora.",
      "Pulsa «Registrar solicitud»; quedará como solicitada hasta que el profesional responda.",
      "En la lista puedes filtrar por estado, buscar y ver los detalles de cada solicitud.",
      "Si cambias de planes, puedes cancelar una solicitud que siga pendiente.",
    ],
    consejo: "Una solicitud no es una cita confirmada. Los perfiles de demostración no atienden citas reales.",
    sugerencias: ["Llévame a odontólogos", "¿Qué le pregunto al odontólogo?", "¿Qué precios tienen los odontólogos?"],
  },
  {
    href: "/buenas-practicas", titulo: "Buenas prácticas",
    resumen: "Son guías cortas para cuidar tu boca: cepillado, hilo dental, alimentación, flúor, encías y controles.",
    pasos: [
      "Elige un tema y sigue sus pasos.",
      "Usa el temporizador de cepillado para llegar a los dos minutos.",
      "Prueba el reto de la semana para formar un hábito nuevo.",
    ],
    consejo: "Puedes pedirme cualquier guía en voz alta, por ejemplo «explícame el cepillado».",
    sugerencias: ["Guía de cepillado", "¿Cómo uso el hilo dental?", "¿Para qué sirve el flúor?"],
  },
  {
    href: "/panel/odontologos", titulo: "Odontólogos",
    resumen: "Es el directorio: encuentras profesionales, sus servicios publicados, reseñas y ubicación de referencia.",
    pasos: [
      "Explora los perfiles y filtra por especialidad o distrito.",
      "Abre un perfil para ver servicios, precios publicados y reseñas.",
      "Desde el perfil puedes solicitar una cita.",
    ],
    consejo: "Los precios son informativos: confírmalos siempre con el profesional.",
    sugerencias: ["¿Qué precios tienen los odontólogos?", "¿Cada cuánto debo ir a control?"],
  },
  {
    href: "/premium", titulo: "Mi plan Premium",
    resumen: "Aquí ves tu plan actual y puedes probar la suscripción Premium con un pago de prueba, sin cargos reales.",
    pasos: [
      "Revisa en la tarjeta si tienes plan Basic o Premium.",
      "Sigue los tres pasos: tu cuenta, el pago de prueba en Stripe y la confirmación.",
      "Usa la tarjeta de prueba 4242 4242 4242 4242; nunca ingreses una tarjeta real.",
    ],
    consejo: "Compara a la derecha qué incluye cada plan: Premium añade el análisis multimodelo y el Historial Premium.",
    sugerencias: ["¿Qué incluye Premium?", "¿Cómo cancelo mi plan?"],
  },
  {
    href: "/cuenta", titulo: "Mi perfil",
    resumen: "Aquí administras tu nombre, el tema claro u oscuro y los accesos de tu cuenta.",
    pasos: [
      "Escribe tu nombre completo y guarda los cambios.",
      "En Apariencia eliges el modo claro u oscuro.",
      "A la derecha tienes accesos a tu plan, al permiso de fotografías y a los resultados compartidos.",
    ],
    consejo: "Si usas un equipo compartido, pulsa «Salir» en la barra superior al terminar.",
    sugerencias: ["Llévame a mi plan Premium", "¿Qué puedo decirte?"],
  },
];

/** Módulo correspondiente a una ruta (el prefijo más largo gana: /panel/odontologos antes que /panel). */
export function guiaParaRuta(ruta: string | null | undefined): GuiaModulo | null {
  if (!ruta) return null;
  return [...GUIAS_MODULO].sort((a, b) => b.href.length - a.href.length)
    .find(g => ruta === g.href || ruta.startsWith(`${g.href}/`)) ?? null;
}

/** Explicación completa de un módulo, con pasos numerados para leerlos o escucharlos. */
export function explicarModulo(guia: GuiaModulo): string {
  return [`Estás en ${guia.titulo}. ${guia.resumen}`, ...guia.pasos.map((p, i) => `${i + 1}. ${p}`), guia.consejo].join("\n");
}

/** Presentación breve al entrar a un módulo, terminando con una oferta de explicar más. */
export function presentarModulo(guia: GuiaModulo): string {
  return `Estás en ${guia.titulo}. ${guia.resumen} ¿Quieres que te explique los pasos?`;
}

export const AYUDA_VOZ = [
  "Puedes hablarme con naturalidad. Por ejemplo:",
  "1. «Explícame esta página» para conocer el módulo en el que estás.",
  "2. «Llévame a mis rutinas», «abre mis solicitudes» o «ve a mi perfil» para moverte por el portal.",
  "3. «¿Cómo va mi rutina?» o cualquier duda de salud bucal, como «¿cómo uso el hilo dental?».",
  "4. «Repite» si no me escuchaste, y «adiós» para terminar la conversación.",
].join("\n");

/** Frases fijas de Denti. Se comparten con el servidor para autorizar su lectura con voz natural. */
export const FRASES_DENTI = {
  saludo: "¡Hola! Soy Denti. Respondo aquí tus dudas generales de salud bucal y, si quieres, te llevo a la guía o módulo que necesites.",
  despedidaVoz: "¡Hasta luego! Cuando quieras, vuelve a llamarme.",
  despedidaTexto: "¡Hasta luego! Aquí estaré cuando me necesites.",
  deAcuerdo: "De acuerdo. ¿En qué más te ayudo?",
  sinGuia: "Esta página todavía no tiene una guía, pero puedes preguntarme lo que necesites.",
  esperando: "Un momento, sigo preparando tu respuesta anterior.",
  seguimosAqui: "Perfecto, seguimos aquí. ¿Qué más deseas consultar?",
  errorRutina: "No pude consultar tu progreso en este momento. Abre Mis rutinas para revisar tus registros e inténtalo nuevamente.",
} as const;

/** Saludo del modo conversación. No incluye el nombre del paciente para no enviarlo a proveedores de voz. */
export function saludoConversacion(guia: GuiaModulo | null): string {
  return `Hola. Te escucho. ${guia ? `Estás en ${guia.titulo}. ¿Quieres que te explique cómo funciona?` : "¿En qué te ayudo?"}`;
}
export const frasePuedoLlevarte = (titulo: string) => `Puedo llevarte a ${titulo}. ¿Quieres ir ahora?`;
export const fraseTeLlevo = (titulo: string) => `Te llevo a ${titulo}.`;

export type ComandoDenti =
  | { tipo: "navegar"; guia: GuiaModulo }
  | { tipo: "explicar" }
  | { tipo: "ayuda" }
  | { tipo: "repetir" }
  | { tipo: "terminar" }
  | { tipo: "afirmar" }
  | { tipo: "negar" };

const normalizar = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();

/** Destinos hablados → módulo. El orden importa: lo más específico primero. */
const DESTINOS: { patron: RegExp; href: string }[] = [
  { patron: /(?:mis )?fotografias guardadas|galeria|mis fotos\b|mis fotografias/, href: "/fotografias" },
  { patron: /prepar\w* (?:una |la |mi )?(?:foto|fotografia)|tomar(?:me)? (?:una )?foto|analisis|analizar/, href: "/analisis" },
  { patron: /resultado|evaluacion/, href: "/resultados" },
  { patron: /rutina|habito/, href: "/paciente/rutinas" },
  { patron: /solicitud|cita/, href: "/solicitudes" },
  { patron: /buenas practicas|guias?\b|consejos/, href: "/buenas-practicas" },
  { patron: /odontolog|dentista|directorio|profesionales/, href: "/panel/odontologos" },
  { patron: /premium|mi plan|suscripcion/, href: "/premium" },
  { patron: /perfil|mi cuenta|configuracion|apariencia/, href: "/cuenta" },
  { patron: /panel|inicio|principal/, href: "/panel" },
];
const VERBO_NAVEGAR = /^(?:(?:por favor|oye denti|denti) )?(?:quiero |puedes |podrias )?(?:llevame|llevarme|lleva|ir|ve|vete|vamos|vayamos|abre|abrir|abreme|muestrame|mostrar|ensename|entra|entrar|pasa|regresa|vuelve|quiero ver)\b/;

/** Interpreta una frase como orden de Denti; devuelve null si es una pregunta normal. */
export function interpretarComandoDenti(frase: string): ComandoDenti | null {
  const t = normalizar(frase);
  if (!t) return null;
  if (/^(?:adios|chao|chau|hasta luego|hasta pronto|terminar|termina|termino|detente|basta|apagate|cerrar|cierra|eso es todo|ya no|ya termine)(?: denti)?(?: gracias)?$/.test(t)
    || /^(?:gracias )?(?:eso es todo|ya termine|terminamos)/.test(t)) return { tipo: "terminar" };
  if (/^(?:repite|repitelo|repitemelo|otra vez|de nuevo|no te escuche|no escuche|no entendi|que dijiste)/.test(t)) return { tipo: "repetir" };
  if (/^(?:si|claro|dale|ok|okay|vale|por favor|de acuerdo|bueno|ya|perfecto|vamos|si por favor|si claro|me parece bien|adelante)(?: denti)?$/.test(t)) return { tipo: "afirmar" };
  if (/^(?:no|ahora no|despues|luego|mejor no|no gracias|todavia no)(?: denti)?$/.test(t)) return { tipo: "negar" };
  if (/(?:que puedo decirte|que puedes hacer|como te uso|como funcionas|que te puedo pedir|que sabes hacer)/.test(t) || t === "ayuda" || t === "ayudame") return { tipo: "ayuda" };
  if (/(?:explica\w*|cuentame|dime) (?:esta|este|la|el) (?:pagina|seccion|pantalla|modulo|parte)|(?:como funciona|de que trata|para que sirve|que hago|que puedo hacer|que hay) (?:aqui|aca|en esta (?:pagina|seccion|pantalla)|esta (?:pagina|seccion|pantalla)|este modulo)|donde estoy/.test(t)) return { tipo: "explicar" };
  if (VERBO_NAVEGAR.test(t)) {
    const destino = DESTINOS.find(d => d.patron.test(t));
    const guia = destino ? GUIAS_MODULO.find(g => g.href === destino.href) : undefined;
    if (guia) return { tipo: "navegar", guia };
  }
  return null;
}

/** Texto apto para voz: sin numeraciones sueltas ni símbolos que el sintetizador lee mal. */
export function textoParaVoz(texto: string): string {
  return texto.replace(/\*\*/g, "").replace(/^\s*(\d)[.)]\s+/gm, "Paso $1: ").replace(/[«»"]/g, "")
    .replace(/↗|→|·/g, ",").replace(/\s*\n+\s*/g, ". ").replace(/\.\s*\./g, ".").trim();
}

/** Divide en frases cortas: Chrome corta las locuciones largas sin avisar. */
export function frasesParaVoz(texto: string): string[] {
  const frases = textoParaVoz(texto).match(/[^.!?]+[.!?]*/g)?.map(f => f.trim()).filter(Boolean) ?? [];
  const grupos: string[] = [];
  for (const frase of frases) {
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.length + frase.length < 180) grupos[grupos.length - 1] = `${ultimo} ${frase}`;
    else grupos.push(frase);
  }
  return grupos;
}
