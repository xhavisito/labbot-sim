# LabBot Scouting

PWA de scouting para LabBot Rescue 2026. Sin servidor ni costo: datos en el celular (localStorage),
funciona offline y se publica en GitHub Pages en `/scouting/`.

- Formulario por match/robot, puntos según §4.4 (ver `src/scoring.ts`; Crítica = 15 como en `src/config/game.ts`).
- SUPUESTO: Plataforma se reparte 10 por robot (el manual da 10 con 1 robot y 20 con 2).
- Pestaña Equipos: promedios y tasas para la pick list.
- Compartir: CSV, QR por trozos (escaneo con Chrome/Android, `BarcodeDetector`) o pegar texto. Se unen por id sin duplicar.

`npm i && npm test && npm run dev` dentro de `scouting/`.
