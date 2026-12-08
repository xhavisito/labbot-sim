# Scouting compartido con Google Sheets (gratis)

1. Entra a sheets.new y crea una hoja llamada "Scouting LabBot".
2. Menú **Extensiones > Apps Script**. Borra el código y pega `docs/scouting-sheets.gs`. Guarda.
3. En Apps Script: **Configuración del proyecto (engrane) > Propiedades de la secuencia de comandos > Agregar propiedad**:
   nombre `PINS`, valor `ana:1234,beto:5678,carla:2468,dani:1357` (nombre:PIN de los 4 recolectores, separados por coma).
4. **Implementar > Nueva implementación > Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier persona**. Implementar y autoriza los permisos.
5. Copia la **URL de la aplicación web** (termina en `/exec`).
6. En la app, pestaña Compartir: pega la URL. Los recolectores escriben además su PIN (solo se guarda mientras la pestaña está abierta); los demás equipos lo dejan vacío y solo leen.

Notas: la hoja `registros` se llena sola (id | ts | json). Si cambias el script, crea una **nueva versión** de la implementación. La URL permite leer los datos a quien la tenga; solo los PINs permiten escribir.
