-- Label Studio compliance approval: the "not classified as hazardous under
-- 29 CFR 1910.1200" flag the builder already prints (LabelContent.not_hazardous)
-- needs a column so approved text keeps it. Additive only.
alter table public.label_content
  add column if not exists not_hazardous boolean not null default false;
