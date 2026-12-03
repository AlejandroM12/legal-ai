# Seguridad

La revisión completa, con evidencia y riesgos residuales, está en [`security/SECURITY_REVIEW.md`](security/SECURITY_REVIEW.md).

Resumen: cada consulta lleva el `user_id` del JWT y un recurso ajeno responde 404 (probado con 40 tests de integración); la evidencia del PDF se trata como dato no confiable, con oraciones que parecen órdenes omitidas del prompt; `JWT_SECRET` no puede ser el de ejemplo; los puertos escuchan solo en localhost; hay límite de intentos en login y registro.
