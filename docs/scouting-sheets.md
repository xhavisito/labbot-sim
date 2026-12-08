# Scouting compartido con Google Sheets (gratis)

1. Entra a sheets.new y crea una hoja llamada "Scouting LabBot".
2. Menú **Extensiones > Apps Script**. Borra el código y pega `docs/scouting-sheets.gs`. Guarda.
3. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier persona**. Implementar y autoriza los permisos.
4. Copia la **URL de la aplicación web** (termina en `/exec`).
5. En la app, pestaña Compartir: pega la URL. Todos los que la pongan leen y escriben.

Notas: la hoja `registros` se llena sola (id | ts | json). Si cambias el script, ve a **Implementar > Administrar implementaciones > Editar > Nueva versión** para que la misma URL se actualice. Cualquiera con la URL puede escribir: no la publiques fuera del equipo.
