# Tago Sistem · Control Ambiental

App web instalable para simular Invernadero 1, Salón de cámara controlada para plantas y Oficina. Usa únicamente escenarios y lecturas ficticias. No hay conexión a equipos, secretos, usuarios, backend, Telegram ni push. Abrí [la guía para usarla y entender las decisiones del modelo](./documentacion.html).

## Cómo iniciar

Servir la carpeta por HTTP local, por ejemplo:

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Abrir `http://127.0.0.1:8080/`. No usar `file://`: el navegador no cargaría correctamente los módulos ni el modo instalable. Para alojar, publicar los archivos estáticos en la raíz del sitio con HTTPS. El service worker está limitado al ámbito de esa carpeta/repositorio. No necesita un compilador ni dependencias de ejecución.

## Archivos

- `engine.js`: perfiles y motor por minuto; no accede a navegador ni equipos.
- `panel-unificado.js`: instancias independientes, reloj, controles, gráfico SVG y bandeja.
- `config.js`: `window.AMBIENTE_CONFIG = { profile, title, hub }`. `null` muestra todas las zonas; `invernadero`, `camara` u `oficina` muestra solo la zona elegida. `hub` es un enlace opcional al panel central.
- `index.html`, `panel-unificado.css`, `assets/`, `documentacion.html` y `guide.js`: presentación y guía.
- `manifest.webmanifest` y `sw.js`: instalación y caché sin conexión. Cambiar la versión de caché en un despliegue que actualice el contenido y conservar nombres relativos.

## Datos y persistencia

Cada minuto simulado actualiza un estado independiente. El gráfico muestra las 91 muestras más recientes (incluye los extremos de una ventana de 90 minutos). La app guarda localmente la pausa, velocidad, estados e historiales recientes. Las ventanas abiertas en el mismo navegador y perfil comparten estado y reloj mediante Web Locks y almacenamiento local. No avanza cerrada ni sincroniza entre dispositivos. Al reiniciar un ambiente se restablece solo ese ambiente. El panel central ejecuta los tres ambientes mientras está abierto y en marcha. El historial de avisos (hasta 120, mensajes fijos y tiempos sintéticos, sin datos ingresados por el usuario) se guarda de forma local, y el panel puede ver eventos de otros repositorios servidos bajo el mismo origen, mismo navegador y mismo perfil. Esto no es sincronización remota, manejo de incidentes de producción, ni push. Diferentes orígenes no comparten bandeja. Con el almacenamiento bloqueado se usa memoria de la pestaña.

## Validación manual

1. En el panel central, pausá y pulsá «+1 min»; mirá los tres relojes y comprobá que avanzaron sin reiniciar.
2. Activá/desactivá una perturbación, cambiá esquema y ajustá objetivo. Leé sus efectos después de avanzar.
3. Filtrá avisos por zona y «Sin revisar»; marcá uno y comprobá que pase a «Revisadas».
4. Abrí un despliegue individual: debe verse solo su zona. Si comparte origen con el panel central, comprobá que un aviso aparezca por el evento de almacenamiento.
5. En móvil, verificá que se puedan tocar los botones sin desplazamiento horizontal. Después de una primera carga, probá instalando (si lo ofrece el navegador) y reabriendo sin internet.
6. No tomes la demo como garantía de seguridad para cargas eléctricas o ejecución de automatismos reales.

## Historial y ciclos

En **Historial**, elegí ambiente, variable y fechas inclusivas. Podés agrupar por día, mes, año o ciclo entero. Mínima y máxima salen de las muestras disponibles, y la media es suma de lecturas / cantidad. Los gráficos no conectan períodos vacíos. Si configurás los límites de un cultivo para una variable, se cuentan los días que registraron algún valor por debajo o por encima, con denominador de días observados.

La primera captura en esta versión usa los minutos recientes disponibles, ancla el último día virtual a la fecha actual en Argentina y sigue el reloj de la simulación. Las fechas no son fechas de mediciones reales; los reinicios empiezan un día nuevo sin reemplazar el registro anterior. El historial conserva hasta cinco años virtuales y los ciclos guardados se limitan a 100 por navegador. No se transfieren mediante el vínculo y no se registra telemetría física. Abrí el historial y pulsá **Graficar y analizar** para consultar las últimas muestras acumuladas.

## Consola gráfica

La portada muestra el reloj **simulado** del primer ambiente configurado. En Ambientes, las agujas de temperatura y humedad representan lecturas, no objetivos; los diales de objetivo siguen en Control automático. El aspecto de grafito se conserva en las otras secciones y el acento del perfil sigue siendo personalizable.

## Consola en una pantalla

El menú cambia la sección sin desplazar el tablero. En Ambientes hay pestañas por zona y por tipo de control; Curvas conserva las doce lecturas en Todas. El contenido largo se divide en páginas con botones. En pantallas bajas o angostas, las curvas se muestran en grupos para conservar el tamaño de los ejes y los puntos. En móvil hay un botón de pantalla completa cuando el navegador lo admite. El calendario de Inicio indica la fecha simulada local; en visores vinculados, muestra la fecha del dispositivo porque el calendario aún no se sincroniza. Vínculo, instalación y ventanas separadas siguen en Monitores. La URL, el identificador de la app instalable y las claves de almacenamiento se mantienen para conservar vínculos y datos.

**Inicio** muestra estado simulado del suministro eléctrico, riego, equipos, cámaras y avisos; no deduce caudal sin medición. **Mín. y máx.** resume todas las variables del ambiente para hoy, la semana anterior, el mes y el año simulados, con cobertura de días. La vista vinculada no tiene acceso al historial completo. El botón **Instalar** queda en el encabezado y, si no aparece el aviso de instalación, muestra los pasos de Chrome.

En teléfonos, la navegación inferior usa iconos con nombres accesibles. Android usa un manifiesto de pantalla completa con el mismo identificador y ruta de inicio; la edición de escritorio conserva su modo de ventana. La página normal tiene la acción **Entrar en navegador**, que solicita pantalla completa solo al tocarla en móvil.

**Circuito** separa Red, Control, Registro e Informe. En móvil, el diagrama muestra el ambiente elegido y reorganiza los nodos según la orientación. En Control se puede elegir la etapa; los datos siguen siendo simulados. El informe conserva la salida a PDF y JSON. En una instalación de Android que todavía arranca con barras, la pantalla de entrada solicita pantalla completa al tocar «Entrar».
