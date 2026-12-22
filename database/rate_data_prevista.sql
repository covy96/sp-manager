-- Data d'incasso prevista per ogni rata (previsione incassi mese per mese +
-- avviso "rata da fatturare"). Facoltativa: le rate senza data restano come prima.
ALTER TABLE suddivisione_pagamenti
  ADD COLUMN IF NOT EXISTS data_prevista date;

CREATE INDEX IF NOT EXISTS suddivisione_pagamenti_data_prevista_idx
  ON suddivisione_pagamenti (data_prevista)
  WHERE data_prevista IS NOT NULL AND pagato = false AND deleted_at IS NULL;
