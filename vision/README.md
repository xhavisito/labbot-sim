# LabBot Vision

Scouting **por visión** para LabBot Rescue 2026 (Robotics WinterFest, LamBot 3478): a partir del video de un match
sigue a los 4 robots sobre la cancha de 9 × 7 m, saca sus trayectorias en metros, sugiere los eventos que se pueden
inferir de la posición y deja marcar el resto a mano. Es una app aparte del simulador y de la app de scouting manual
(`../scouting/`); no comparte código con ellas, solo reglas, valores y el formato de CSV.

Inspiración funcional: [Parallax](https://parallax.team2102.org/) (FRC 2102), que rastrea los robots en el video de
transmisión, los identifica y los convierte en posiciones de campo y datos de scouting. Aquí se replica la idea
(video → calibración → trayectorias → datos), sin copiar nada de su código, marca ni diseño. Diferencias: LabBot no
tiene bumpers con número ni transmisión con gráficos, así que **la identidad la da la persona al marcar cada robot**
y no hay OCR ni detección con red neuronal; todo corre en el navegador, sin servidor.

```bash
cd vision
npm install
npm run dev          # http://localhost:5173
npm test             # homografía, seguimiento, análisis y puntos (Vitest)
npm run build
npm run smoke        # navegador real con un video sintético (requiere build; en la nube CHROMIUM_PATH=/opt/pw-browsers/chromium; necesita ffmpeg)
```

Publicada junto al simulador en `/vision/` (ver `.github/workflows/deploy.yml`).

## Flujo
1. **Video**: archivo (cualquier formato que reproduzca el navegador) o cámara. Lo ideal es cámara fija y vista alta.
2. **Calibrar**: 4 clics en las esquinas de la cancha, en el orden indicado. Se calcula la homografía imagen → cancha
   (`src/geometry.ts`) y se dibujan sobre el video las Zonas de Inicio, la Plataforma y las Cámaras para comprobarla.
3. **Robots**: en el cuadro de inicio, «Marcar» y clic en el centro de cada robot (con su número de equipo). «Aquí»
   fija el segundo del video en que empieza AUTO.
4. **Seguimiento**: «Analizar desde aquí» busca el robot cuadro por cuadro (plantilla en RGB con predicción de
   velocidad, `src/tracker.ts`, a 2/5/10 cuadros/s) y lo convierte a metros. Si lo pierde, esa muestra se marca como
   estimada y no cuenta para distancias ni eventos.
5. **Eventos**: al terminar se sugieren solos la **Línea de Autónomo** y la **Plataforma**; las Muestras N1/N2/N3, la
   Muestra Crítica y las faltas se marcan con botones o teclas sobre el video (Q/W/E, R, F, T; 1–4 elige robot;
   espacio, ←/→). El periodo (AUTO/TELEOP) sale del reloj del match.
6. **Resumen**: puntos por robot y por alianza (con RP), mapa de calor, distancia y velocidad. «Guardar match» lo deja en
   el navegador; la pestaña **Equipos** promedia varios matches.

Exporta JSON (todo, con trayectorias), CSV de eventos, CSV de trayectorias, CSV de equipos y un **CSV con las mismas
columnas que la app de scouting manual**, para importarlo allá y comparar lo visto por video contra lo capturado a mano.

## Reglas usadas (manual del reto, `game manual copy 2026.pdf`; resumen en `../docs/reglas-reto.md`)
| Dato | Valor | Sección |
|---|---|---|
| Duración | AUTO 15 s + TELEOP 135 s; ENDGAME = últimos 30 s | §2, §4.2, §4.3, §4.3.1 |
| Línea de Autónomo | 5 por robot; RP si cruzan los dos | §4.4, D1, D2 |
| Muestras N1/N2/N3 | AUTO 5/10/18; TELEOP y ENDGAME 2/6/15 | §4.4 |
| Plataforma | 10 con 1 robot, 20 con 2 (no acumulable), al sonar la bocina | §4.3.1, §4.4, D5 |
| Muestra Crítica | **35** (el manual dice 15; Xhavi lo cambió y es el valor de `src/config/game.ts`) | §4.4 |
| Faltas | Foul 4 y Tech Foul 8 para el contrario; 2 Yellow = Red = 0 puntos | §4.5, §4.6, §4.3.3 |
| RP | victoria 2, empate 1, línea de ambos 1, Crítica 1, Dominio ≥ 10 muestras 1 | §4.4 |

## SUPUESTOS (el manual no los especifica)
- **Línea de Autónomo**: cruza quien empieza en su Zona de Inicio y, en AUTO, deja su chasis (65 × 65 cm, §7.2)
  completamente fuera de ella durante 3 muestras seguidas (antirruido). Zonas de ≈ 1.0 × 1.0 m medidas de la figura (D1).
- **Plataforma**: cuenta si el centro del robot está dentro de la huella de la Plataforma en la mayoría de las muestras
  de los últimos 2 s del match (D5: basta estar apoyado en la rampa). El análisis no ve si hay contacto con la alfombra.
- **Posición**: el punto marcado se trata como si estuviera en el piso; con vistas oblicuas los robots altos se
  desplazan hacia atrás. Mejor calibrar con cámara alta.
- **Plataforma por robot**: cada robot suma 10 en su fila; la alianza reparte 10/20 sin acumular.
- **Red Card**: aquí solo pierde los puntos de ese robot (no los de toda la alianza, a diferencia del simulador, D10).
- Los saltos de más de 4 m/s entre muestras se descartan como error de seguimiento.
- Advertencias (no se agregan solas): estar en la Plataforma antes del endgame (§4.6, punto 9), cruzar la línea central en
  AUTO (§4.2; falta no especificada) y salir de la cancha (§4.6, punto 7).
- Dominio de Cámara: solo cuenta las Muestras detectadas/marcadas, no las que ya estuvieran en la Cámara.

## Límites del MVP
- Un robot a la vez no se re-identifica si se cruzan o se tapan: si el seguimiento se pierde, vuelve a marcarlo y
  analiza otra vez desde ese punto.
- No detecta Muestras ni anotaciones por sí solo: son eventos marcados por una persona (modo «etiquetado asistido»).
- Rendimiento: ~5 cuadros/s da un match de 150 s en menos de unos minutos en una laptop normal; sube a 10 para robots rápidos.
