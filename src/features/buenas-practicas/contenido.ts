export type CategoriaGuia = "Higiene diaria" | "Prevención" | "Señales de alerta";
export type GuiaBucal = {
  id: string;
  categoria: CategoriaGuia;
  titulo: string;
  descripcion: string;
  duracion: string;
  pasos: readonly string[];
  consejo: string;
  fuente: { nombre: string; url: string };
};

export const GUIAS_BUCALES: readonly GuiaBucal[] = [
  {
    id: "cepillado",
    categoria: "Higiene diaria",
    titulo: "Cepillado correcto",
    descripcion: "Dos minutos, dos veces al día, con pasta dental fluorada.",
    duracion: "2 minutos · 2 veces al día",
    pasos: [
      "Usa un cepillo de cerdas suaves y una pasta dental con flúor. Cepíllate dos veces al día durante dos minutos.",
      "Inclina las cerdas unos 45° hacia la línea de las encías. Haz movimientos cortos con poca presión para retirar la placa.",
      "Limpia la cara externa, la interna y la superficie con la que masticas. Para la cara interna de los dientes delanteros, pon el cepillo en vertical y muévelo suavemente de arriba abajo.",
      "Cambia el cepillo cada tres o cuatro meses, o antes si las cerdas se abren o se desgastan.",
    ],
    consejo: "Usa un temporizador de dos minutos y recorre siempre las mismas zonas. Por ejemplo, empieza arriba y termina abajo, sin saltarte las caras internas.",
    fuente: {
      nombre: "American Dental Association · Cepillos y técnica de cepillado",
      url: "https://www.ada.org/resources/ada-library/oral-health-topics/toothbrushes/",
    },
  },
  {
    id: "hilo",
    categoria: "Higiene diaria",
    titulo: "Limpieza interdental",
    descripcion: "Retira la placa de los espacios que el cepillo no alcanza.",
    duracion: "Una vez al día",
    pasos: [
      "Limpia entre los dientes todos los días con hilo dental u otro limpiador interdental adecuado para ti.",
      "Guía el hilo entre los dientes con suavidad. Evita que golpee la encía al pasar.",
      "Cuando llegues al borde de la encía, curva el hilo en forma de C contra un diente. Deslízalo suavemente por su costado y repite en el diente vecino.",
      "Continúa con el resto de la boca, incluida la parte posterior del último diente. Si la limpieza te sigue causando dolor o te cuesta hacerla con brackets o un puente, pide orientación a tu odontólogo.",
    ],
    consejo: "Asocia el hilo a una rutina que ya tengas. Puedes usarlo antes o después de cepillarte, por ejemplo, al prepararte para dormir.",
    fuente: {
      nombre: "American Dental Association · Uso del hilo dental",
      url: "https://www.mouthhealthy.org/all-topics-a-z/flossing/",
    },
  },
  {
    id: "alimentacion",
    categoria: "Prevención",
    titulo: "Alimentación y azúcar",
    descripcion: "Reduce los azúcares libres para ayudar a prevenir caries.",
    duracion: "Hábitos cotidianos",
    pasos: [
      "Las bacterias de la placa usan los azúcares libres para producir ácidos que desgastan la superficie del diente con el tiempo.",
      "Identifica fuentes de azúcares libres. Incluyen el azúcar que se añade a los alimentos y bebidas, además del que está presente en la miel, los jarabes y los jugos de fruta.",
      "Reduce el consumo de bebidas azucaradas y elige agua simple como bebida habitual.",
      "Al elegir una merienda, opta con más frecuencia por fruta entera en lugar de dulces o jugos.",
    ],
    consejo: "Para empezar, cambia la gaseosa o el jugo que tomas con el almuerzo por agua simple.",
    fuente: {
      nombre: "Organización Mundial de la Salud · Azúcares y caries dental",
      url: "https://www.who.int/es/news-room/fact-sheets/detail/sugars-and-dental-caries",
    },
  },
  {
    id: "fluor",
    categoria: "Prevención",
    titulo: "Protección con flúor",
    descripcion: "Aprende cómo el flúor protege el esmalte y ayuda a prevenir caries.",
    duracion: "En cada cepillado",
    pasos: [
      "La caries comienza cuando los ácidos que producen las bacterias dañan el esmalte, la capa externa del diente. Puede empezar sin causar dolor.",
      "El flúor ayuda a fortalecer el esmalte y puede detener o revertir el daño temprano, antes de que se forme una cavidad.",
      "Usa pasta dental con flúor dos veces al día y complementa el cepillado con limpieza entre los dientes.",
      "Acude a controles odontológicos regulares. Si notas una mancha nueva, dolor o sensibilidad, consulta para que un profesional evalúe la causa.",
    ],
    consejo: "Al comprar tu próxima pasta dental, revisa el envase y elige una que indique que contiene flúor.",
    fuente: {
      nombre: "Instituto Nacional de Investigación Dental y Craneofacial · Caries dental",
      url: "https://www.nidcr.nih.gov/espanol/temas-de-salud/la-caries-dental",
    },
  },
  {
    id: "controles",
    categoria: "Prevención",
    titulo: "Controles preventivos",
    descripcion: "Aprovecha la consulta para revisar tu salud bucal y tu rutina.",
    duracion: "Según indicación odontológica",
    pasos: [
      "Programa revisiones regulares. Pregunta al odontólogo cuándo te conviene volver según tus necesidades.",
      "Revisa con el profesional tu rutina de cepillado, limpieza entre los dientes y consumo de alimentos y bebidas con azúcar.",
      "Si te cuesta limpiar un espacio entre dos dientes, pide que te orienten sobre la herramienta que mejor se adapte a ti.",
      "Acuerda una rutina de cuidado en casa que puedas mantener y comenta en el siguiente control qué te resultó difícil.",
    ],
    consejo: "Lleva una pregunta concreta a tu consulta. Por ejemplo: «Me cuesta pasar el hilo entre estas muelas, ¿qué herramienta podría usar?».",
    fuente: {
      nombre: "American Dental Association · Recomendaciones de cuidado bucal",
      url: "https://www.mouthhealthy.org/oral-health-recommendations",
    },
  },
  {
    id: "encias",
    categoria: "Señales de alerta",
    titulo: "Cuidado de las encías",
    descripcion: "Reconoce señales que merecen una evaluación odontológica.",
    duracion: "Cuidado diario y revisión ante síntomas",
    pasos: [
      "La placa que queda alrededor de los dientes puede irritar las encías y endurecerse hasta formar sarro. El sarro requiere una limpieza profesional.",
      "Para reducir la acumulación de placa, cepíllate dos veces al día con pasta con flúor y limpia entre los dientes todos los días.",
      "Observa si las encías sangran, se hinchan o se retraen. El mal aliento persistente, el dolor al masticar y los dientes flojos también merecen revisión.",
      "Si notas alguna de estas señales, solicita una evaluación odontológica. Una revisión permite identificar la causa y orientar el cuidado.",
    ],
    consejo: "Si ves sangre al cepillarte, observa en qué zona ocurre y cuéntaselo a tu odontólogo durante la evaluación.",
    fuente: {
      nombre: "Instituto Nacional de Investigación Dental y Craneofacial · Enfermedad de las encías",
      url: "https://www.nidcr.nih.gov/espanol/temas-de-salud/la-enfermedad-de-las-encias",
    },
  },
  {
    id: "sensibilidad",
    categoria: "Señales de alerta",
    titulo: "Sensibilidad dental al frío y al calor",
    descripcion: "Conoce cuándo consultar por dolor o sensibilidad en los dientes.",
    duracion: "Consulta si persiste",
    pasos: [
      "La sensibilidad puede sentirse al tomar bebidas frías o calientes. Tiene distintas causas y una fotografía no permite identificarlas.",
      "Mantén el cepillado suave con pasta fluorada y evita frotar con fuerza.",
      "Si la molestia continúa o se repite, solicita una evaluación odontológica para conocer la causa y las opciones apropiadas.",
    ],
    consejo: "Anota cuándo aparece la molestia y coméntalo en tu consulta.",
    fuente: { nombre: "American Dental Association · Sensibilidad dental", url: "https://www.mouthhealthy.org/all-topics-a-z/sensitive-teeth/" },
  },
  {
    id: "protesis",
    categoria: "Higiene diaria",
    titulo: "Limpieza de prótesis dentales",
    descripcion: "Cuidados diarios para una dentadura o prótesis removible.",
    duracion: "Todos los días",
    pasos: [
      "Limpia la prótesis removible diariamente siguiendo las indicaciones de tu odontólogo y del fabricante.",
      "Limpia también las encías y los dientes naturales que conserves. Retira la prótesis durante un período diario según la orientación profesional.",
      "Si la prótesis lastima, se mueve o se rompe, consulta con un profesional; no intentes ajustarla por tu cuenta.",
    ],
    consejo: "Pregunta en tu revisión qué productos son adecuados para tu prótesis.",
    fuente: { nombre: "American Dental Association · Hábitos saludables en adultos", url: "https://www.mouthhealthy.org/life-stages/adults/healthy-habits-adults-over-60" },
  },
  {
    id: "urgencias",
    categoria: "Señales de alerta",
    titulo: "Urgencias dentales y golpes",
    descripcion: "Identifica situaciones que requieren atención inmediata o urgente.",
    duracion: "Actúa sin demora",
    pasos: [
      "Si hay hinchazón importante de la boca o el cuello con dificultad para respirar, o sangrado intenso que no se detiene, busca atención de emergencia inmediatamente.",
      "Un diente permanente que se sale por un golpe necesita atención odontológica urgente, incluso si no encuentras el diente.",
      "Si encuentras el diente permanente, evita tocar la raíz y sigue las indicaciones de un servicio odontológico urgente. No intentes reimplantar un diente de leche.",
    ],
    consejo: "Ante un golpe o dolor intenso, contacta con un servicio de atención odontológica sin demorar la consulta.",
    fuente: { nombre: "NHS · Atención dental urgente", url: "https://www.nhs.uk/nhs-services/dentists/how-to-find-an-nhs-dentist-in-an-emergency/" },
  },
  {
    id: "dolor-dental",
    categoria: "Señales de alerta",
    titulo: "Dolor de muela o de dientes",
    descripcion: "Orientación para buscar atención ante dolor dental persistente.",
    duracion: "Consulta odontológica",
    pasos: [
      "El dolor de muela puede tener distintas causas. Un asistente o una fotografía no pueden determinar cuál es.",
      "Si el dolor persiste, aumenta o interfiere con tus actividades o el sueño, solicita atención odontológica.",
      "Si además tienes hinchazón severa y dificultad para respirar o tragar, busca atención de emergencia de inmediato.",
    ],
    consejo: "Describe al profesional cuándo comenzó el dolor y si hay inflamación o fiebre.",
    fuente: { nombre: "NHS · Dolor dental", url: "https://www.nhs.uk/symptoms/toothache/" },
  },
  { id: "boca-seca", categoria: "Señales de alerta", titulo: "Boca seca y saliva", descripcion: "Cómo afrontar la sequedad de boca y cuándo consultar.", duracion: "Cuidados diarios", pasos: ["Bebe agua con frecuencia y evita el tabaco y el alcohol, que pueden resecar la boca.", "La sequedad persistente puede tener distintas causas; consulta con un profesional, especialmente si dificulta comer o tragar.", "No suspendas medicamentos por tu cuenta: comenta tus síntomas al profesional que los indicó."], consejo: "Lleva a la consulta una lista de tus medicamentos sin compartirla en el chat.", fuente: { nombre: "NIDCR · Boca seca", url: "https://www.nidcr.nih.gov/health-info/dry-mouth" } },
  { id: "mal-aliento", categoria: "Higiene diaria", titulo: "Mal aliento persistente", descripcion: "Hábitos para cuidar el aliento y saber cuándo pedir ayuda.", duracion: "Cuidado diario", pasos: ["Cepíllate dos veces al día y limpia entre tus dientes diariamente.", "Bebe agua y comenta con tu odontólogo si tienes sequedad o mal aliento persistente.", "El mal aliento puede tener varias causas; una revisión ayuda a orientarlas."], consejo: "Pregunta en consulta cómo limpiar la lengua suavemente.", fuente: { nombre: "ADA · Preguntas sobre la visita dental", url: "https://www.mouthhealthy.org/dental-care/questions-about-going-to-the-dentist" } },
  { id: "aftas", categoria: "Señales de alerta", titulo: "Aftas y llagas en la boca", descripcion: "Cuándo consultar por una úlcera o llaga bucal.", duracion: "Observa su evolución", pasos: ["Evita alimentos que irriten la zona y usa un cepillo suave.", "Consulta a un odontólogo o médico si la llaga dura más de tres semanas, sangra o empeora.", "Una lesión persistente requiere revisión; no es posible identificar su causa por una fotografía."], consejo: "Recuerda cuándo apareció la llaga para contárselo al profesional.", fuente: { nombre: "NHS · Úlceras bucales", url: "https://www.nhs.uk/conditions/mouth-ulcers/" } },
  { id: "bruxismo", categoria: "Señales de alerta", titulo: "Bruxismo: apretar o rechinar dientes", descripcion: "Señales de apretamiento de mandíbula y desgaste dental.", duracion: "Consulta si hay molestias", pasos: ["Apretar o rechinar puede acompañarse de dolor mandibular o sensibilidad.", "Si notas dolor, desgaste o sospechas que rechinas los dientes, consulta a un odontólogo.", "Un profesional puede valorar si necesitas una protección; no todos los casos requieren el mismo tratamiento."], consejo: "Comenta si alguien ha notado que rechinas durante el sueño.", fuente: { nombre: "NHS · Bruxismo", url: "https://www.nhs.uk/symptoms/teeth-grinding/" } },
  { id: "embarazo", categoria: "Prevención", titulo: "Salud bucal durante el embarazo", descripcion: "Cuidados dentales y consulta odontológica en el embarazo.", duracion: "Durante el embarazo", pasos: ["Mantén el cepillado con pasta fluorada y la limpieza entre dientes.", "Informa a tu odontólogo que estás embarazada para planificar la atención adecuada.", "Consulta si aparecen molestias o sangrado de encías; no pospongas una evaluación necesaria por tu cuenta."], consejo: "Lleva tus dudas sobre encías y cuidado dental a la próxima consulta.", fuente: { nombre: "ADA · Salud dental y embarazo", url: "https://www.mouthhealthy.org/life-stages/pregnancy/pregnancy-dental-concerns" } },
  { id: "tabaco", categoria: "Prevención", titulo: "Tabaco y salud de la boca", descripcion: "Cómo el consumo de tabaco afecta la salud bucal.", duracion: "Prevención continua", pasos: ["El tabaco aumenta el riesgo de problemas bucales, incluido el cáncer oral.", "Si consumes tabaco, conversa con un profesional de salud sobre apoyo para dejarlo.", "Consulta por llagas, manchas o bultos persistentes; no intentes diagnosticarlos con una foto."], consejo: "Pide ayuda profesional para elegir un plan para dejar el tabaco.", fuente: { nombre: "NIDCR · Cáncer oral", url: "https://www.nidcr.nih.gov/health-info/oral-cancer" } },
  { id: "infancia", categoria: "Prevención", titulo: "Salud bucal de niñas y niños", descripcion: "Acompañamiento familiar para prevenir caries infantiles.", duracion: "Desde la infancia", pasos: ["Acompaña el cepillado y pide al odontólogo indicaciones adecuadas para la edad.", "Reduce las bebidas azucaradas y evita acostumbrar al niño a dormir con un biberón con bebidas azucaradas.", "Programa controles y consulta al profesional sobre el uso apropiado de pasta fluorada."], consejo: "Convierte el cepillado acompañado en parte de la rutina familiar.", fuente: { nombre: "CDC · Salud bucal infantil", url: "https://www.cdc.gov/oral-health/hcp/conversation-tips/talking-to-pregnant-women-about-oral-health.html" } },
  { id: "sangrado-encias", categoria: "Señales de alerta", titulo: "Sangrado de encías al cepillarse", descripcion: "Qué hacer si las encías sangran durante la higiene.", duracion: "Consulta si persiste", pasos: ["Continúa limpiando suavemente dientes y encías con un cepillo de cerdas suaves.", "El sangrado o inflamación persistente merece una evaluación odontológica.", "Busca atención urgente si el sangrado de la boca es intenso y no se detiene."], consejo: "Anota cuándo aparece el sangrado para comentarlo en consulta.", fuente: { nombre: "NHS · Enfermedad de las encías", url: "https://www.nhs.uk/conditions/gum-disease/" } },
  { id: "diente-roto", categoria: "Señales de alerta", titulo: "Diente roto o astillado", descripcion: "Orientación ante una fractura o golpe en un diente.", duracion: "Solicita una revisión", pasos: ["Contacta con un odontólogo para valorar el diente roto y la urgencia de la atención.", "Una fractura importante o un diente que salió por un golpe requiere atención urgente.", "Ante una lesión grave de cara o mandíbula, sangrado incontrolable o dificultad para respirar, acude a emergencias."], consejo: "Si encuentras un fragmento, pregunta al profesional cómo conservarlo y llevarlo a la cita.", fuente: { nombre: "NHS · Tratamientos dentales", url: "https://www.nhs.uk/live-well/healthy-teeth-and-gums/dental-treatments/" } },
  { id: "muela-juicio", categoria: "Señales de alerta", titulo: "Molestias en la muela del juicio", descripcion: "Cuándo revisar dolor o inflamación en las muelas posteriores.", duracion: "Consulta si hay molestias", pasos: ["El dolor en la parte posterior de la boca puede tener distintas causas; una revisión permite evaluarlas.", "Si el dolor persiste o afecta el sueño o las actividades, solicita atención odontológica.", "La hinchazón severa con dificultad para respirar o tragar requiere atención de emergencia."], consejo: "Indica al profesional desde cuándo tienes dolor o inflamación.", fuente: { nombre: "NHS · Dolor dental", url: "https://www.nhs.uk/symptoms/toothache/" } },
  { id: "cepillo", categoria: "Higiene diaria", titulo: "Elegir y cambiar el cepillo dental", descripcion: "Cerdas suaves y recambio del cepillo de dientes.", duracion: "Revisión periódica", pasos: ["Elige un cepillo de cerdas suaves que puedas usar cómodamente en todas las superficies.", "Cámbialo cada tres o cuatro meses, o antes si las cerdas están abiertas o desgastadas.", "Pregunta a tu odontólogo si necesitas ayuda para elegir entre cepillo manual y eléctrico."], consejo: "Revisa las cerdas al cambiar de estación para recordar el recambio.", fuente: { nombre: "ADA · Cepillos dentales", url: "https://www.ada.org/resources/ada-library/oral-health-topics/toothbrushes/" } },
  { id: "placa-sarro", categoria: "Prevención", titulo: "Placa y sarro dental", descripcion: "Diferencias entre placa dental y sarro endurecido.", duracion: "Prevención diaria", pasos: ["La placa puede acumularse alrededor de dientes y encías.", "Cepíllate con pasta fluorada y limpia entre dientes a diario para reducir la placa.", "El sarro endurecido requiere limpieza profesional; no intentes retirarlo con objetos punzantes."], consejo: "Pregunta durante tu revisión cómo limpiar las zonas donde se acumula placa.", fuente: { nombre: "NHS · Salud de las encías", url: "https://www.nhs.uk/conditions/gum-disease/" } },
  { id: "manchas-color", categoria: "Señales de alerta", titulo: "Manchas y cambios de color dental", descripcion: "Qué hacer si notas una mancha nueva o cambio de tonalidad.", duracion: "Consulta ante cambios", pasos: ["El color de los dientes varía y una fotografía no determina la causa de una mancha.", "Si observas un cambio nuevo, dolor o sensibilidad, solicita una valoración odontológica.", "Mantén la higiene diaria y evita intentar tratamientos agresivos sin orientación profesional."], consejo: "Describe al odontólogo cuándo notaste el cambio y si hay molestias.", fuente: { nombre: "NIDCR · Caries dental", url: "https://www.nidcr.nih.gov/espanol/temas-de-salud/la-caries-dental" } },
  { id: "control-odontologico", categoria: "Prevención", titulo: "Preparar una consulta odontológica", descripcion: "Preguntas útiles antes de una revisión o limpieza dental.", duracion: "Antes de tu cita", pasos: ["Anota tus dudas, molestias y cambios recientes para conversar con el profesional.", "Pregunta por tu higiene, la frecuencia de controles y las opciones que se adapten a tus necesidades.", "Informa al profesional de condiciones de salud y medicamentos por un canal apropiado, no en el chat público."], consejo: "Lleva una pregunta concreta sobre tu rutina a la consulta.", fuente: { nombre: "ADA · Preguntas sobre la visita dental", url: "https://www.mouthhealthy.org/dental-care/questions-about-going-to-the-dentist" } },
  { id: "diente-caido", categoria: "Señales de alerta", titulo: "Diente permanente que se cayó por un golpe", descripcion: "Busca atención odontológica urgente ante la pérdida traumática de un diente.", duracion: "Atención urgente", pasos: ["Contacta inmediatamente con un servicio odontológico urgente, incluso si no encuentras el diente.", "Si encuentras el diente permanente, evita tocar la raíz y pide instrucciones al servicio de urgencias.", "No intentes reimplantar un diente de leche. Ante una lesión grave o dificultad respiratoria, acude a emergencias."], consejo: "La rapidez de la atención puede ser importante: no esperes a que desaparezca el dolor.", fuente: { nombre: "NHS · Diente avulsionado", url: "https://www.nhs.uk/conditions/knocked-out-tooth/" } },
] as const;

export const CATEGORIAS_GUIA = ["Todos", "Higiene diaria", "Prevención", "Señales de alerta"] as const;
