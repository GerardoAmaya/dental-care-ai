-- Fase 7: hallazgos confirmados desde una lectura de radiografía con IA.
-- Solo cambia la restricción; ninguna fila se toca (el trigger de solo alta no
-- se dispara).
ALTER TABLE finding_event DROP CONSTRAINT finding_event_source;
ALTER TABLE finding_event
  ADD CONSTRAINT finding_event_source CHECK (source IN ('manual', 'dictation', 'radiograph'));
