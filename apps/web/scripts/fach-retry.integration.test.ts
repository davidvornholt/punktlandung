import { describe, expect, it } from 'bun:test';
import {
  createFach,
  listFaecher,
} from '#/features/faecher/services/fach-service.ts';
import { createHalbjahr } from '#/features/halbjahre/services/halbjahr-service.ts';
import { standardgewichtung } from '#/shared/noten/fach-gewichtung.ts';
import { firstHalbjahr, withFach } from './halbjahr-fachstand-test-helpers.ts';

const { schoolYear } = firstHalbjahr;

const latein = {
  id: 'latein',
  schoolYear,
  name: 'Latein',
  shortName: 'L',
  gewichtung: standardgewichtung,
};

describe('A repeated save of a new Fach', () => {
  it('leaves one Fach, with what was entered last', () =>
    withFach(async (provided) => {
      await provided(createHalbjahr(firstHalbjahr));
      await provided(createFach(latein));
      // The answer never arrived, so the form is still open and is sent again.
      await provided(createFach({ ...latein, name: 'Latein 2' }));

      const faecher = await provided(listFaecher(schoolYear));
      expect(faecher.map((fach) => fach.name)).toEqual([
        'Mathematik',
        'Latein 2',
      ]);
    }));
});
