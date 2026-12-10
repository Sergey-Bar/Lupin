import React from 'react';
import { Select } from '@lupin/ui';
import { PERSONAS, personaById } from '../lib/personas.js';
import { usePreferences } from '../theme/preferences.js';

/**
 * Which persona Home is read as. It changes the order of what needs you and the shortcuts,
 * never what the API returns; the choice is stored per browser and carried in the address
 * (`/dashboard/for/:persona`), so a link opens the same reading.
 *
 * The field is `@lupin/ui`'s `Select` rather than a raw select element, so it is styled and
 * announced like every other field in the product.
 */
export function PersonaPicker({
  navigate,
}: {
  navigate: (to: string) => void;
}): React.ReactElement {
  const { preferences, update } = usePreferences();
  return (
    <Select
      aria-label="Persona"
      containerClassName="w-auto"
      className="h-8 w-auto pe-8 ps-2 py-1"
      id="persona-picker"
      label="Viewing as"
      value={preferences.persona ?? ''}
      options={[
        { value: '', label: 'Everyone' },
        ...PERSONAS.map((persona) => ({ value: persona.id, label: persona.label })),
      ]}
      onChange={(event) => {
        const id = event.target.value;
        if (id === '') {
          update({ persona: null });
          navigate('/dashboard/now');
          return;
        }
        const persona = personaById(id);
        if (persona === undefined) return;
        update({ persona: persona.id });
        navigate(`/dashboard/for/${persona.id}`);
      }}
    />
  );
}
