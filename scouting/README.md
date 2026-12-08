# LabBot Scouting

PWA de scouting para LabBot Rescue 2026. Sin servidor ni costo: datos en el celular (localStorage),
funciona offline y se publica en GitHub Pages en `/scouting/`.

- Formulario por match/robot, puntos según §4.4 (ver `src/scoring.ts`; Crítica = 15 como en `src/config/game.ts`).
- SUPUESTO: Plataforma se reparte 10 por robot (el manual da 10 con 1 robot y 20 con 2).
- Pestaña Equipos: promedios y tasas para la pick list.
- Compartir: CSV, QR por trozos (escaneo con Chrome/Android, `BarcodeDetector`) o pegar texto. Se unen por id sin duplicar.

`npm i && npm test && npm run dev` dentro de `scouting/`.

## Scouting compartido (Supabase gratis)
Los 4 recolectores escriben; todos leen los mismos datos. Sin servidor propio.
1. Crea un proyecto gratis en supabase.com.
2. SQL Editor: pega y ejecuta `../docs/scouting.sql`, luego (con tus PINs) los `insert into collectors ...` del final.
3. Settings > API: copia **Project URL** y la llave **anon** (pública; la seguridad la dan las reglas del SQL, nunca uses la `service_role`).
4. En la app, pestaña Compartir: pega URL y llave. Recolectores además ponen su PIN; los demás equipos lo dejan vacío (solo lectura).
   Opcional: compilar con `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` para que vengan precargadas.
- Offline: lo capturado queda en cola y se sube solo al recuperar red (cada 60 s y al volver online).
- Duplicados: un registro por match+equipo; si dos lo capturan, gana la edición más reciente.
- CSV/QR siguen como respaldo.
