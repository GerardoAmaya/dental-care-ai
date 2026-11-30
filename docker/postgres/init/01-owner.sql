-- Solo corre al crear el volumen (y en el CI, a mano). Dueño de la base igual
-- que en Neon: sin superusuario, con CREATEROLE y con BYPASSRLS, que Neon le da
-- al dueño del proyecto (verificado el 29 de noviembre de 2026). Así lo que
-- pasa en local pasa en producción. La barrera de RLS es el rol de la API,
-- dental_app, que no tiene BYPASSRLS (docs/adr/0003).
CREATE ROLE dental_owner LOGIN PASSWORD 'dental_owner_dev_only' CREATEROLE CREATEDB BYPASSRLS;
ALTER DATABASE dental OWNER TO dental_owner;
\connect dental
ALTER SCHEMA public OWNER TO dental_owner;
