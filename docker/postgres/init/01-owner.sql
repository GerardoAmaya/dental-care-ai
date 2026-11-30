-- Solo corre al crear el volumen. Dueño de la base SIN superusuario, igual
-- que en Neon: un superusuario se salta RLS aunque la tabla tenga FORCE, y los
-- errores de aislamiento quedarían escondidos en local.
CREATE ROLE dental_owner LOGIN PASSWORD 'dental_owner_dev_only' CREATEROLE CREATEDB;
ALTER DATABASE dental OWNER TO dental_owner;
\connect dental
ALTER SCHEMA public OWNER TO dental_owner;
