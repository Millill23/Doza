-- Исправляем только первую букву имени. Пустые имена оставляем как есть.
WITH names AS (
    SELECT id, name, regexp_replace(name, '^[[:space:]]+', '') AS trimmed
    FROM customers
), normalized AS (
    SELECT id, name,
           upper(translate(left(trimmed, 1),
               'абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
               'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'
           )) || substr(trimmed, 2) AS corrected
    FROM names
    WHERE trimmed <> ''
)
UPDATE customers AS customer
SET name = normalized.corrected
FROM normalized
WHERE customer.id = normalized.id
  AND customer.name = normalized.name
  AND customer.name IS DISTINCT FROM normalized.corrected;
