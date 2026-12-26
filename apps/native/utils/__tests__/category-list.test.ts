/** The phone reads core's one category list (slice SM0): its names and pictures are the ones it always had. */
import { describe, expect, it } from 'vitest';
import { CATEGORY_META } from '../../constants/categories';
import { categoryChipLabel } from '../map-filters';

describe('the phone\'s categories', () => {
    it('names and pictures are unchanged', () => {
        expect(Object.entries(CATEGORY_META).map(([id, m]) => `${id} ${m.emoji} ${m.label}`)).toEqual([
            'all 🏷️ All Categories', 'food 🥕 Food', 'services 🤝 Services', 'labour 👷 Labour', 'tools 🛠️ Tools',
            'goods 📦 Goods', 'garden 🌻 Garden', 'housing 🏠 Housing', 'transport 🚲 Transport', 'education 📚 Education',
            'arts 🎨 Arts', 'health 🌿 Health', 'care ❤️ Care', 'animals 🐾 Animals', 'tech 💻 Tech', 'energy ☀️ Energy',
            'mindset 📜 Mindset', 'general 🌱 General',
        ]);
    });

    it.each(['constructor', '__proto__', 'toString'])('a saved choice of "%s" reads as All Categories', (id) => {
        expect(categoryChipLabel(id, false)).toBe(categoryChipLabel('all', false));
    });
});
