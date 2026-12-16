ALTER TABLE public.score_details
  ADD COLUMN IF NOT EXISTS dropdown_option_id uuid
  REFERENCES public.scoring_field_options(id) ON DELETE SET NULL;

DO $$
DECLARE
  expected_count integer;
BEGIN
  SELECT COUNT(*) INTO expected_count
  FROM public.scoring_field_options
  WHERE id IN (
    'effac743-ac3a-456f-9087-d1db16ea3d73','6fff1c8a-b979-43ed-bf4f-6e9591f46735',
    'cb5e3ffe-c8aa-4b33-b477-00eb521a9c9e','70f9877e-d6c1-43ce-bbfc-17f3195e21d4',
    '1c870a76-1ae8-4a6e-8bcd-807769aab4d8','25da6251-7f59-4d24-8873-afa35779706c',
    '03360127-5a16-4dc2-97eb-96dab6d2d652','470e5b15-8cf7-4784-bee0-8cfa16b95f81',
    'b5e577ef-284e-47c8-8130-e220fd21be55','85631771-d286-4ceb-87fd-07eb311c6af0',
    '5314691b-0817-4a51-a16f-0cf20d00e09d','0e662c6b-de26-4cc2-8391-757fb362cf5f',
    '7bdb91c2-0a06-4867-8dd4-4aec2745c6ea','36664e5e-ba15-4c17-b85f-2a17d729c293',
    '97ac6150-a070-47e1-bbfa-a6d0c5468a90','04a0d45c-82db-4beb-b23a-070ddac29073',
    'fbeedf44-8485-4f92-91b0-1c381df77021','7d6622b9-1400-445a-9cee-d20794a04631',
    '5f738dc2-1998-4e42-89eb-f9fe6677513d','ae8b65a3-8230-4cc9-9c31-1cd74d04e4f7',
    'f277e174-fc7b-4757-b1e7-0f4060b09f3d','3319ed2e-4080-4b0d-bb0a-92e553289238',
    'c5fd2888-3e24-4c10-a172-091dc7ed48aa','370ad1b0-a6fc-4197-b2f8-46430cb5a384'
  );
  IF expected_count <> 24 THEN
    RAISE EXCEPTION 'Expected 24 audited dropdown options, found %', expected_count;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.scoring_field_options
    WHERE id IN (
      'effac743-ac3a-456f-9087-d1db16ea3d73','6fff1c8a-b979-43ed-bf4f-6e9591f46735',
      'cb5e3ffe-c8aa-4b33-b477-00eb521a9c9e','70f9877e-d6c1-43ce-bbfc-17f3195e21d4',
      '1c870a76-1ae8-4a6e-8bcd-807769aab4d8','25da6251-7f59-4d24-8873-afa35779706c',
      '03360127-5a16-4dc2-97eb-96dab6d2d652','470e5b15-8cf7-4784-bee0-8cfa16b95f81',
      'b5e577ef-284e-47c8-8130-e220fd21be55','85631771-d286-4ceb-87fd-07eb311c6af0',
      '5314691b-0817-4a51-a16f-0cf20d00e09d','0e662c6b-de26-4cc2-8391-757fb362cf5f',
      '7bdb91c2-0a06-4867-8dd4-4aec2745c6ea','36664e5e-ba15-4c17-b85f-2a17d729c293',
      '97ac6150-a070-47e1-bbfa-a6d0c5468a90','04a0d45c-82db-4beb-b23a-070ddac29073',
      'fbeedf44-8485-4f92-91b0-1c381df77021','7d6622b9-1400-445a-9cee-d20794a04631',
      '5f738dc2-1998-4e42-89eb-f9fe6677513d','ae8b65a3-8230-4cc9-9c31-1cd74d04e4f7',
      'f277e174-fc7b-4757-b1e7-0f4060b09f3d','3319ed2e-4080-4b0d-bb0a-92e553289238',
      'c5fd2888-3e24-4c10-a172-091dc7ed48aa','370ad1b0-a6fc-4197-b2f8-46430cb5a384'
    ) AND value IS DISTINCT FROM label::numeric
  ) THEN
    RAISE EXCEPTION 'An audited dropdown point value changed; refusing to recover selections from assumptions';
  END IF;
END $$;

UPDATE public.score_details AS sd
SET dropdown_option_id = legacy.option_id
FROM (VALUES
  ('effac743-ac3a-456f-9087-d1db16ea3d73'::uuid, 8.5::numeric),
  ('6fff1c8a-b979-43ed-bf4f-6e9591f46735'::uuid, 9::numeric),
  ('cb5e3ffe-c8aa-4b33-b477-00eb521a9c9e'::uuid, 9.5::numeric),
  ('70f9877e-d6c1-43ce-bbfc-17f3195e21d4'::uuid, 10::numeric),
  ('1c870a76-1ae8-4a6e-8bcd-807769aab4d8'::uuid, 10.5::numeric),
  ('25da6251-7f59-4d24-8873-afa35779706c'::uuid, 11::numeric),
  ('03360127-5a16-4dc2-97eb-96dab6d2d652'::uuid, 1.5::numeric),
  ('470e5b15-8cf7-4784-bee0-8cfa16b95f81'::uuid, 2::numeric),
  ('b5e577ef-284e-47c8-8130-e220fd21be55'::uuid, 2.5::numeric),
  ('85631771-d286-4ceb-87fd-07eb311c6af0'::uuid, 1.5::numeric),
  ('5314691b-0817-4a51-a16f-0cf20d00e09d'::uuid, 2::numeric),
  ('0e662c6b-de26-4cc2-8391-757fb362cf5f'::uuid, 2.5::numeric),
  ('7bdb91c2-0a06-4867-8dd4-4aec2745c6ea'::uuid, 8.5::numeric),
  ('36664e5e-ba15-4c17-b85f-2a17d729c293'::uuid, 9::numeric),
  ('97ac6150-a070-47e1-bbfa-a6d0c5468a90'::uuid, 9.5::numeric),
  ('04a0d45c-82db-4beb-b23a-070ddac29073'::uuid, 10::numeric),
  ('fbeedf44-8485-4f92-91b0-1c381df77021'::uuid, 10.5::numeric),
  ('7d6622b9-1400-445a-9cee-d20794a04631'::uuid, 11::numeric),
  ('5f738dc2-1998-4e42-89eb-f9fe6677513d'::uuid, 1.5::numeric),
  ('ae8b65a3-8230-4cc9-9c31-1cd74d04e4f7'::uuid, 2::numeric),
  ('f277e174-fc7b-4757-b1e7-0f4060b09f3d'::uuid, 2.5::numeric),
  ('3319ed2e-4080-4b0d-bb0a-92e553289238'::uuid, 1.5::numeric),
  ('c5fd2888-3e24-4c10-a172-091dc7ed48aa'::uuid, 2::numeric),
  ('370ad1b0-a6fc-4197-b2f8-46430cb5a384'::uuid, 2.5::numeric)
) AS legacy(option_id, saved_points)
JOIN public.scoring_field_options AS o ON o.id = legacy.option_id
WHERE sd.field_id = o.field_id
  AND sd.points = legacy.saved_points
  AND sd.created_at < '2026-12-16 04:00:00+00'
  AND sd.dropdown_option_id IS DISTINCT FROM legacy.option_id;