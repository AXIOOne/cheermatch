import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync('drizzle/migrations/0022_fix_all_star_international_dropdown_values.sql', 'utf8');
const recoveryMigration = readFileSync('drizzle/migrations/0023_recover_all_star_dropdown_selections.sql', 'utf8');

const optionFieldIds = [
  ...Array(6).fill('b1-level-1'),
  ...Array(3).fill('standing-level-1'),
  ...Array(3).fill('running-level-1'),
  ...Array(6).fill('b1-level-2-7'),
  ...Array(3).fill('standing-level-2-7'),
  ...Array(3).fill('running-level-2-7'),
] as const;

const auditedOptions = [
  ['effac743-ac3a-456f-9087-d1db16ea3d73', '8.5', 0],
  ['6fff1c8a-b979-43ed-bf4f-6e9591f46735', '9.0', 0],
  ['cb5e3ffe-c8aa-4b33-b477-00eb521a9c9e', '9.5', 0],
  ['70f9877e-d6c1-43ce-bbfc-17f3195e21d4', '10.0', 0],
  ['1c870a76-1ae8-4a6e-8bcd-807769aab4d8', '10.5', 0],
  ['25da6251-7f59-4d24-8873-afa35779706c', '11.0', 0],
  ['03360127-5a16-4dc2-97eb-96dab6d2d652', '0.5', 1.5],
  ['470e5b15-8cf7-4784-bee0-8cfa16b95f81', '1.0', 2],
  ['b5e577ef-284e-47c8-8130-e220fd21be55', '1.5', 2.5],
  ['85631771-d286-4ceb-87fd-07eb311c6af0', '0.5', 1.5],
  ['5314691b-0817-4a51-a16f-0cf20d00e09d', '1.0', 2],
  ['0e662c6b-de26-4cc2-8391-757fb362cf5f', '1.5', 2.5],
  ['7bdb91c2-0a06-4867-8dd4-4aec2745c6ea', '8.5', 0],
  ['36664e5e-ba15-4c17-b85f-2a17d729c293', '9.0', 0],
  ['97ac6150-a070-47e1-bbfa-a6d0c5468a90', '9.5', 0],
  ['04a0d45c-82db-4beb-b23a-070ddac29073', '10.0', 0],
  ['fbeedf44-8485-4f92-91b0-1c381df77021', '10.5', 0],
  ['7d6622b9-1400-445a-9cee-d20794a04631', '11.0', 0],
  ['5f738dc2-1998-4e42-89eb-f9fe6677513d', '0.5', 1.5],
  ['ae8b65a3-8230-4cc9-9c31-1cd74d04e4f7', '1.0', 2],
  ['f277e174-fc7b-4757-b1e7-0f4060b09f3d', '1.5', 2.5],
  ['3319ed2e-4080-4b0d-bb0a-92e553289238', '0.5', 1.5],
  ['c5fd2888-3e24-4c10-a172-091dc7ed48aa', '1.0', 2],
  ['370ad1b0-a6fc-4197-b2f8-46430cb5a384', '1.5', 2.5],
] as const;

describe('All Star International numeric dropdown values', () => {
  let db: PGlite;

  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`CREATE TABLE public.scoring_field_options (
      id uuid PRIMARY KEY, field_id text NOT NULL, label text NOT NULL, value numeric NOT NULL
    );
    CREATE TABLE public.scores (id text PRIMARY KEY, total_score numeric NOT NULL);
    CREATE TABLE public.score_details (
      id text PRIMARY KEY, score_id text NOT NULL, field_id text NOT NULL,
      points numeric NOT NULL, created_at timestamptz NOT NULL
    );
    INSERT INTO public.scores VALUES ('current-event-score', 96.56);
    INSERT INTO public.score_details VALUES (
      'current-event-detail', 'current-event-score', 'standing-level-2-7', 2.50,
      '2026-12-15 20:00:00+00'
    );`);
    for (const [index, option] of auditedOptions.entries()) {
      await db.query('INSERT INTO public.scoring_field_options VALUES ($1, $2, $3, $4)', [option[0], optionFieldIds[index], option[1], option[2]]);
    }
  });

  afterEach(async () => { await db.close(); });

  it('makes every audited numeric label award exactly its displayed points', async () => {
    await db.exec(`${migration}\n${recoveryMigration}`);
    const result = await db.query('SELECT label, value FROM public.scoring_field_options');
    expect(result.rows).toHaveLength(24);
    for (const row of result.rows as { label: string; value: string }[]) {
      expect(Number(row.value)).toBe(Number(row.label));
    }
  });

  it('leaves an existing current-event score and detail unchanged', async () => {
    await db.exec(`${migration}\n${recoveryMigration}`);
    const result = await db.query(`SELECT s.total_score, sd.points
      FROM public.scores s JOIN public.score_details sd ON sd.score_id = s.id`);
    expect(result.rows).toEqual([{ total_score: '96.56', points: '2.50' }]);
  });

  it('recovers the exact original Standing Tumbling choice without changing its points', async () => {
    await db.exec(`${migration}\n${recoveryMigration}`);
    const result = await db.query(`SELECT sd.points, sd.dropdown_option_id, o.label
      FROM public.score_details sd
      LEFT JOIN public.scoring_field_options o ON o.id = sd.dropdown_option_id
      WHERE sd.id = 'current-event-detail'`);
    expect(result.rows).toEqual([{
      points: '2.50',
      dropdown_option_id: 'f277e174-fc7b-4757-b1e7-0f4060b09f3d',
      label: '1.5',
    }]);
  });

  it('recovers the original 0.5 and 1.0 Running Tumbling choices', async () => {
    await db.query(`INSERT INTO public.score_details VALUES
      ('legacy-low', 'current-event-score', 'running-level-2-7', 1.50, '2026-12-15 20:00:00+00'),
      ('legacy-medium', 'current-event-score', 'running-level-2-7', 2.00, '2026-12-15 20:00:00+00')`);
    await db.exec(`${migration}\n${recoveryMigration}`);
    const result = await db.query(`SELECT sd.id, o.label FROM public.score_details sd
      JOIN public.scoring_field_options o ON o.id = sd.dropdown_option_id
      WHERE sd.id IN ('legacy-low', 'legacy-medium') ORDER BY sd.id`);
    expect(result.rows).toEqual([
      { id: 'legacy-low', label: '0.5' },
      { id: 'legacy-medium', label: '1.0' },
    ]);
  });

  it('does not relabel a selection newly saved after the correction', async () => {
    await db.query(`INSERT INTO public.score_details VALUES
      ('new-high', 'current-event-score', 'standing-level-2-7', 1.50, '2026-12-16 05:00:00+00')`);
    await db.exec(`${migration}\n${recoveryMigration}`);
    const result = await db.query(`SELECT dropdown_option_id FROM public.score_details WHERE id = 'new-high'`);
    expect(result.rows).toEqual([{ dropdown_option_id: null }]);
  });

  it('refuses to overwrite an option that changed after the audit', async () => {
    await db.query(`UPDATE public.scoring_field_options SET value = 9.75
      WHERE id = 'effac743-ac3a-456f-9087-d1db16ea3d73'`);
    await expect(db.exec(migration)).rejects.toThrow('refusing to overwrite');
  });
});
